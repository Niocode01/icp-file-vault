import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Folder, UserProfile } from "../backend";
import { useFileDelete } from "../blob-storage/FileStorage";
import {
  buildBlobPath,
  getFileType,
  getParentPath,
  normalizePath,
} from "../lib/fileUtils";
import { useActor } from "./useActor";
import { useInternetIdentity } from "./useInternetIdentity";

export function useGetCallerUserProfile() {
  const { actor, isFetching: actorFetching } = useActor();

  const query = useQuery<UserProfile | null>({
    queryKey: ["currentUserProfile"],
    queryFn: async () => {
      if (!actor) throw new Error("Actor not available");
      return actor.getCallerUserProfile();
    },
    enabled: !!actor && !actorFetching,
    retry: false,
  });

  return {
    ...query,
    isLoading: actorFetching || query.isLoading,
    isFetched: !!actor && query.isFetched,
  };
}

export function useSaveCallerUserProfile() {
  const { actor } = useActor();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (profile: UserProfile) => {
      if (!actor) throw new Error("Actor not available");
      return actor.saveCallerUserProfile(profile);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["currentUserProfile"] });
    },
  });
}

export function useFileQueries() {
  const { actor, isFetching } = useActor();
  const queryClient = useQueryClient();
  // identity consumed in FileUpload/MediaViewer; kept here for potential auth-gated queries
  const { identity } = useInternetIdentity();
  void identity;

  // ── Folder contents ───────────────────────────────────────────────────

  const useFolderContents = (path: string) => {
    const normalizedPath = normalizePath(path);

    return useQuery<Folder | null>({
      queryKey: ["folder-contents", normalizedPath],
      queryFn: async () => {
        if (!actor) return null;

        try {
          if (normalizedPath === "") {
            const [allFolders, rootContents] = await Promise.all([
              actor.listAllFolders(),
              actor.listFolderContents("").catch(() => null),
            ]);

            const rootFiles = rootContents?.files ?? [];
            const rootSubfolders = allFolders
              .filter(
                (f) => f.path !== "" && f.path !== "/" && !f.path.includes("/"),
              )
              .map((f) => f.path)
              .sort();

            return {
              name: "root",
              path: "",
              files: rootFiles,
              subfolders: rootSubfolders,
            };
          }

          const result = await actor.listFolderContents(normalizedPath);
          if (result) {
            const allFolders = await actor.listAllFolders();
            const expectedSubfolders = allFolders
              .filter((f) => {
                if (f.path === normalizedPath) return false;
                if (!f.path.startsWith(`${normalizedPath}/`)) return false;
                return !f.path
                  .substring(normalizedPath.length + 1)
                  .includes("/");
              })
              .map((f) => f.path)
              .sort();

            const mergedSubfolders = Array.from(
              new Set([...result.subfolders, ...expectedSubfolders]),
            ).sort();

            return { ...result, subfolders: mergedSubfolders };
          }

          return result;
        } catch (error) {
          console.error(
            `Error fetching folder contents for "${normalizedPath}":`,
            error,
          );
          if (normalizedPath === "") {
            return { name: "root", path: "", files: [], subfolders: [] };
          }
          return null;
        }
      },
      enabled: !!actor && !isFetching,
      staleTime: 0,
      gcTime: 1000 * 30,
      retry: (failureCount) => normalizedPath !== "" && failureCount < 2,
    });
  };

  // ── All folders ───────────────────────────────────────────────────────

  const useAllFolders = () => {
    return useQuery<Folder[]>({
      queryKey: ["all-folders"],
      queryFn: async () => {
        if (!actor) return [];
        try {
          return await actor.listAllFolders();
        } catch (error) {
          console.error("Error fetching all folders:", error);
          return [];
        }
      },
      enabled: !!actor && !isFetching,
      staleTime: 0,
    });
  };

  // ── Create folder ─────────────────────────────────────────────────────

  const useCreateFolder = () => {
    return useMutation({
      mutationFn: async ({
        name,
        parentPath,
      }: {
        name: string;
        parentPath: string;
      }) => {
        if (!actor) throw new Error("Actor not available");

        const trimmedName = name.trim();
        if (!trimmedName) throw new Error("Folder name cannot be empty");
        if (trimmedName.includes("/") || trimmedName.includes("\\")) {
          throw new Error("Folder name cannot contain / or \\ characters");
        }

        const normalizedParentPath = normalizePath(parentPath);
        const folderPath = buildBlobPath(normalizedParentPath, trimmedName);

        try {
          const existing = await actor.listFolderContents(folderPath);
          if (existing) {
            throw new Error(
              `Folder "${trimmedName}" already exists in this location`,
            );
          }
        } catch (error) {
          if (
            error instanceof Error &&
            error.message.includes("already exists")
          ) {
            throw error;
          }
        }

        if (normalizedParentPath !== "") {
          const parentFolder =
            await actor.listFolderContents(normalizedParentPath);
          if (!parentFolder) throw new Error("Parent folder does not exist");
        }

        await actor.createFolder(trimmedName, folderPath);
        return {
          folderPath,
          name: trimmedName,
          parentPath: normalizedParentPath,
        };
      },
      onSuccess: async ({ folderPath, name, parentPath }) => {
        queryClient.setQueryData(["folder-contents", folderPath], {
          name,
          path: folderPath,
          files: [],
          subfolders: [],
        });

        const parentData = queryClient.getQueryData<Folder>([
          "folder-contents",
          parentPath,
        ]);
        if (parentData) {
          if (!parentData.subfolders.includes(folderPath)) {
            queryClient.setQueryData(["folder-contents", parentPath], {
              ...parentData,
              subfolders: [...parentData.subfolders, folderPath].sort(),
            });
          }
        } else if (actor) {
          try {
            const freshParent = await actor.listFolderContents(parentPath);
            if (freshParent) {
              const merged = Array.from(
                new Set([...freshParent.subfolders, folderPath]),
              ).sort();
              queryClient.setQueryData(["folder-contents", parentPath], {
                ...freshParent,
                subfolders: merged,
              });
            }
          } catch (err) {
            console.error("Error fetching parent folder after creation:", err);
          }
        }

        await queryClient.invalidateQueries({ queryKey: ["all-folders"] });

        const refetchWithRetry = async (attempt = 0): Promise<void> => {
          if (attempt >= 3) {
            const cur = queryClient.getQueryData<Folder>([
              "folder-contents",
              parentPath,
            ]);
            if (cur && !cur.subfolders.includes(folderPath)) {
              queryClient.setQueryData(["folder-contents", parentPath], {
                ...cur,
                subfolders: [...cur.subfolders, folderPath].sort(),
              });
            }
            return;
          }

          const delay = attempt === 0 ? 150 : attempt === 1 ? 400 : 700;
          await new Promise((r) => setTimeout(r, delay));
          if (!actor) return;

          try {
            const fresh = await actor.listFolderContents(parentPath);
            if (fresh) {
              const merged = Array.from(
                new Set([...fresh.subfolders, folderPath]),
              ).sort();
              queryClient.setQueryData(["folder-contents", parentPath], {
                ...fresh,
                subfolders: merged,
              });
              if (!fresh.subfolders.includes(folderPath) && attempt < 2) {
                await refetchWithRetry(attempt + 1);
              }
            }
          } catch (err) {
            console.error("Error refetching parent folder:", err);
          }
        };

        await refetchWithRetry();
        // No trailing invalidateQueries — it races with the retry loop
      },
    });
  };

  // ── Upload file ───────────────────────────────────────────────────────

  const useUploadFile = () => {
    return useMutation({
      mutationFn: async ({
        name,
        size,
        folderPath,
      }: {
        name: string;
        size: bigint;
        folderPath: string;
      }) => {
        if (!actor) throw new Error("Actor not available");

        const normalizedFolderPath = normalizePath(folderPath);

        if (normalizedFolderPath !== "") {
          let folder = await actor.listFolderContents(normalizedFolderPath);
          if (!folder) {
            const folderName =
              normalizedFolderPath.split("/").pop() ?? "folder";
            await actor.createFolder(folderName, normalizedFolderPath);
            folder = await actor.listFolderContents(normalizedFolderPath);
          }
        }

        const folder = await actor.listFolderContents(normalizedFolderPath);
        if (folder) {
          const filePath = buildBlobPath(normalizedFolderPath, name);
          if (folder.files.some((f) => f === filePath)) {
            throw new Error(`File "${name}" already exists in this folder`);
          }
        }

        const fileType = getFileType(name);
        await actor.uploadFile(name, size, normalizedFolderPath, fileType);
        return { name, size, folderPath: normalizedFolderPath };
      },
      onSuccess: async ({ folderPath }) => {
        await queryClient.invalidateQueries({ queryKey: ["all-folders"] });
        await queryClient.refetchQueries({
          queryKey: ["folder-contents", folderPath],
        });
      },
    });
  };

  // ── Delete file ───────────────────────────────────────────────────────

  const useDeleteFile = () => {
    const { deleteFile: deleteBlobFile } = useFileDelete();

    return useMutation({
      mutationFn: async ({
        filePath,
        folderPath,
      }: {
        filePath: string;
        folderPath: string;
      }) => {
        if (!actor) throw new Error("Actor not available");

        const normalizedFolderPath = normalizePath(folderPath);

        try {
          await actor.deleteFile(filePath);
        } catch (error) {
          console.error("Backend deleteFile failed:", error);
          throw new Error("Failed to remove file from folder");
        }

        try {
          await actor.dropFileReference(filePath);
        } catch {
          // Non-fatal
        }

        try {
          await deleteBlobFile(filePath);
        } catch {
          // Non-fatal
        }

        return { filePath, folderPath: normalizedFolderPath };
      },
      onMutate: async ({ filePath, folderPath }) => {
        const normalizedFolderPath = normalizePath(folderPath);
        await queryClient.cancelQueries({
          queryKey: ["folder-contents", normalizedFolderPath],
        });

        const previousFolderData = queryClient.getQueryData<Folder>([
          "folder-contents",
          normalizedFolderPath,
        ]);

        if (previousFolderData) {
          queryClient.setQueryData(["folder-contents", normalizedFolderPath], {
            ...previousFolderData,
            files: previousFolderData.files.filter((f) => f !== filePath),
          });
        }

        return { previousFolderData, normalizedFolderPath };
      },
      onError: (_err, _vars, context) => {
        if (context?.previousFolderData && context?.normalizedFolderPath) {
          queryClient.setQueryData(
            ["folder-contents", context.normalizedFolderPath],
            context.previousFolderData,
          );
        }
      },
      onSuccess: async ({ filePath, folderPath }) => {
        queryClient.removeQueries({
          queryKey: ["file-url", filePath],
          exact: true,
        });
        queryClient.removeQueries({
          queryKey: ["file-reference", filePath],
          exact: true,
        });
        queryClient.removeQueries({
          queryKey: ["decrypted-file", filePath],
          exact: true,
        });

        const cur = queryClient.getQueryData<Folder>([
          "folder-contents",
          folderPath,
        ]);
        if (cur?.files.includes(filePath)) {
          queryClient.setQueryData(["folder-contents", folderPath], {
            ...cur,
            files: cur.files.filter((f) => f !== filePath),
          });
        }

        await queryClient.invalidateQueries({
          queryKey: ["folder-contents", folderPath],
          exact: true,
        });
        await queryClient.invalidateQueries({
          queryKey: ["all-folders"],
          exact: true,
        });

        await new Promise((r) => setTimeout(r, 200));

        const refetchAndVerify = async (attempt = 0): Promise<void> => {
          if (attempt >= 3) {
            const final = queryClient.getQueryData<Folder>([
              "folder-contents",
              folderPath,
            ]);
            if (final?.files.includes(filePath)) {
              queryClient.setQueryData(["folder-contents", folderPath], {
                ...final,
                files: final.files.filter((f) => f !== filePath),
              });
            }
            return;
          }

          if (!actor) return;
          try {
            const fresh = await actor.listFolderContents(folderPath);
            if (fresh) {
              queryClient.setQueryData(["folder-contents", folderPath], {
                ...fresh,
                files: fresh.files.filter((f) => f !== filePath),
              });
              if (fresh.files.includes(filePath) && attempt < 2) {
                await new Promise((r) => setTimeout(r, 300));
                await refetchAndVerify(attempt + 1);
              }
            }
          } catch (err) {
            console.error("Error verifying file deletion:", err);
          }
        };

        await refetchAndVerify();
        // No onSettled — it would race with the verify loop
      },
    });
  };

  // ── Delete folder ─────────────────────────────────────────────────────

  const useDeleteFolder = () => {
    const { deleteFile: deleteBlobFile } = useFileDelete();

    const deleteFolderRecursively = async (
      folderPath: string,
    ): Promise<void> => {
      if (!actor) throw new Error("Actor not available");
      const normalizedFolderPath = normalizePath(folderPath);

      const folder = await actor.listFolderContents(normalizedFolderPath);
      if (folder) {
        for (const fp of folder.files) {
          try {
            await deleteBlobFile(fp);
            await actor.dropFileReference(fp);
          } catch (err) {
            console.error(`Failed to delete file ${fp}:`, err);
          }
        }
        for (const sf of folder.subfolders) {
          try {
            await deleteFolderRecursively(sf);
          } catch (err) {
            console.error(`Failed to delete subfolder ${sf}:`, err);
          }
        }
      }
      await actor.deleteFolder(normalizedFolderPath);
    };

    return useMutation({
      mutationFn: deleteFolderRecursively,
      onSuccess: async (_, folderPath) => {
        const normalizedFolderPath = normalizePath(folderPath);
        const parentPath = getParentPath(normalizedFolderPath);

        const parentData = queryClient.getQueryData<Folder>([
          "folder-contents",
          parentPath,
        ]);
        if (parentData) {
          queryClient.setQueryData(["folder-contents", parentPath], {
            ...parentData,
            subfolders: parentData.subfolders.filter(
              (sf) => sf !== normalizedFolderPath,
            ),
          });
        }

        queryClient.removeQueries({
          queryKey: ["folder-contents", normalizedFolderPath],
        });

        for (const query of queryClient.getQueryCache().getAll()) {
          const key0 = query.queryKey[0];
          const key1 = query.queryKey[1];
          if (
            (key0 === "file-url" ||
              key0 === "decrypted-file" ||
              key0 === "folder-contents") &&
            typeof key1 === "string" &&
            (key1.startsWith(`${normalizedFolderPath}/`) ||
              key1 === normalizedFolderPath)
          ) {
            queryClient.removeQueries({ queryKey: query.queryKey });
          }
        }

        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: ["folder-contents", parentPath],
          }),
          queryClient.invalidateQueries({ queryKey: ["all-folders"] }),
          queryClient.invalidateQueries({ queryKey: ["folder-contents"] }),
        ]);
      },
    });
  };

  // ── Drop file reference ───────────────────────────────────────────────

  const useDropFileReference = () => {
    return useMutation({
      mutationFn: async (filePath: string) => {
        if (!actor) throw new Error("Actor not available");
        return actor.dropFileReference(filePath);
      },
    });
  };

  // ── Move file ─────────────────────────────────────────────────────────

  const useMoveFile = () => {
    return useMutation({
      mutationFn: async ({
        filePath,
        sourceFolderPath,
        destinationFolderPath,
      }: {
        filePath: string;
        sourceFolderPath: string;
        destinationFolderPath: string;
      }) => {
        if (!actor) throw new Error("Actor not available");

        const src = normalizePath(sourceFolderPath);
        const dest = normalizePath(destinationFolderPath);

        if (dest !== "") {
          let destFolder = await actor.listFolderContents(dest);
          if (!destFolder) {
            const folderName = dest.split("/").pop() ?? "folder";
            await actor.createFolder(folderName, dest);
            destFolder = await actor.listFolderContents(dest);
          }
        }

        const destFolder = await actor.listFolderContents(dest);
        if (destFolder) {
          const fileName = filePath.split("/").pop() ?? filePath;
          const newPath = buildBlobPath(dest, fileName);
          if (destFolder.files.some((f) => f === newPath)) {
            throw new Error(
              `File "${fileName}" already exists in the destination folder`,
            );
          }
        }

        await actor.moveFile(filePath, src, dest);
        return {
          filePath,
          sourceFolderPath: src,
          destinationFolderPath: dest,
        };
      },
      onSuccess: async ({ sourceFolderPath, destinationFolderPath }) => {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: ["folder-contents", sourceFolderPath],
          }),
          queryClient.invalidateQueries({
            queryKey: ["folder-contents", destinationFolderPath],
          }),
          queryClient.invalidateQueries({ queryKey: ["all-folders"] }),
        ]);
      },
    });
  };

  return {
    useFolderContents,
    useAllFolders,
    useCreateFolder,
    useUploadFile,
    useDeleteFile,
    useDeleteFolder,
    useDropFileReference,
    useMoveFile,
  };
}
