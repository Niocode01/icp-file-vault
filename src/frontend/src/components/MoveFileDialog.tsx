import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Folder, FolderOpen, Home } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { Folder as FolderType } from "../backend";
import { useFileQueries } from "../hooks/useQueries";

interface MoveFileDialogProps {
  isOpen: boolean;
  onClose: () => void;
  filePath: string;
  fileName: string;
  currentFolderPath: string;
}

// Helper function to normalize paths consistently
function normalizePath(path: string): string {
  if (!path || path === "/" || path === "") return "";
  const cleaned = path.replace(/^\/+|\/+$/g, "");
  return cleaned;
}

// Helper function to get display name for folder
function getFolderDisplayName(folder: FolderType): string {
  if (folder.path === "" || folder.path === "/") {
    return "Root Folder (Home)";
  }
  return folder.name || folder.path.split("/").pop() || folder.path;
}

// Helper function to get display path for folder
function getFolderDisplayPath(folder: FolderType): string {
  if (folder.path === "" || folder.path === "/") {
    return "/";
  }
  return `/${folder.path}`;
}

export function MoveFileDialog({
  isOpen,
  onClose,
  filePath,
  fileName,
  currentFolderPath,
}: MoveFileDialogProps) {
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const { useAllFolders, useMoveFile } = useFileQueries();
  const { data: folders, isLoading } = useAllFolders();
  const moveFileMutation = useMoveFile();

  const handleMove = async () => {
    if (selectedFolder === null) {
      toast.error("Please select a destination folder");
      return;
    }

    const normalizedCurrent = normalizePath(currentFolderPath);
    const normalizedSelected = normalizePath(selectedFolder);

    if (normalizedSelected === normalizedCurrent) {
      toast.error("File is already in this folder");
      return;
    }

    try {
      await moveFileMutation.mutateAsync({
        filePath,
        sourceFolderPath: normalizedCurrent,
        destinationFolderPath: normalizedSelected,
      });

      const destinationName =
        normalizedSelected === ""
          ? "Root Folder"
          : selectedFolder.split("/").pop() || selectedFolder;
      toast.success(`Moved ${fileName} to ${destinationName}`);
      setSelectedFolder(null);
      onClose();
    } catch (error) {
      console.error("Move failed:", error);
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error occurred";
      toast.error(`Move failed: ${errorMessage}`);
    }
  };

  const handleClose = () => {
    setSelectedFolder(null);
    onClose();
  };

  // Normalize current folder path for comparison
  const normalizedCurrentPath = normalizePath(currentFolderPath);

  // Filter out the current folder and prepare available destinations
  const availableFolders: FolderType[] = [];

  // Add root folder if not current
  if (normalizedCurrentPath !== "") {
    availableFolders.push({
      name: "root",
      path: "",
      files: [],
      subfolders: [],
    });
  }

  // Add other folders (excluding current)
  if (folders) {
    for (const folder of folders) {
      const normalizedFolderPath = normalizePath(folder.path);
      if (
        normalizedFolderPath !== normalizedCurrentPath &&
        normalizedFolderPath !== ""
      ) {
        availableFolders.push(folder);
      }
    }
  }

  // Sort folders: root first, then alphabetically
  const sortedFolders = availableFolders.sort((a, b) => {
    const pathA = normalizePath(a.path);
    const pathB = normalizePath(b.path);

    if (pathA === "") return -1;
    if (pathB === "") return 1;

    const nameA = a.name || pathA.split("/").pop() || pathA;
    const nameB = b.name || pathB.split("/").pop() || pathB;
    return nameA.localeCompare(nameB);
  });

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Move "{fileName}"</DialogTitle>
        </DialogHeader>

        <div className="py-4">
          <p className="text-sm text-muted-foreground mb-4">
            Select a destination folder:
          </p>

          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary" />
            </div>
          ) : sortedFolders.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Folder className="h-8 w-8 mx-auto mb-2" />
              <p>No other folders available</p>
              <p className="text-xs mt-1">
                Create more folders to move files between them
              </p>
            </div>
          ) : (
            <ScrollArea className="max-h-64">
              <div className="space-y-2">
                {sortedFolders.map((folder) => {
                  const normalizedPath = normalizePath(folder.path);
                  const isRoot = normalizedPath === "";

                  return (
                    <button
                      key={folder.path || "root"}
                      type="button"
                      className={`w-full flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-colors text-left ${
                        selectedFolder === folder.path
                          ? "border-primary bg-primary/5"
                          : "border-border hover:bg-muted/50"
                      }`}
                      onClick={() => setSelectedFolder(folder.path)}
                      aria-pressed={selectedFolder === folder.path}
                    >
                      {isRoot ? (
                        <Home
                          className={`h-5 w-5 ${selectedFolder === folder.path ? "text-primary" : "text-muted-foreground"}`}
                        />
                      ) : selectedFolder === folder.path ? (
                        <FolderOpen className="h-5 w-5 text-primary" />
                      ) : (
                        <Folder className="h-5 w-5 text-muted-foreground" />
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="font-medium truncate">
                          {getFolderDisplayName(folder)}
                        </p>
                        <p className="text-sm text-muted-foreground truncate">
                          {getFolderDisplayPath(folder)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </ScrollArea>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={handleClose}
            disabled={moveFileMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            onClick={handleMove}
            disabled={
              selectedFolder === null ||
              moveFileMutation.isPending ||
              sortedFolders.length === 0
            }
          >
            {moveFileMutation.isPending ? "Moving..." : "Move File"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
