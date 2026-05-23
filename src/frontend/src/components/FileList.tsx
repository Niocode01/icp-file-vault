import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertCircle,
  Download,
  Eye,
  File,
  FileText,
  Folder,
  FolderOpen,
  Image,
  MoreVertical,
  Move,
  Shield,
  Trash2,
  Video,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { Folder as FolderType } from "../backend";
import { useFileUrl } from "../blob-storage/FileStorage";
import { useFileQueries } from "../hooks/useQueries";
import { getFileType, normalizePath } from "../lib/fileUtils";
import { MediaViewer } from "./MediaViewer";
import { MoveFileDialog } from "./MoveFileDialog";

interface FileListProps {
  folderData: FolderType | null | undefined;
  currentPath: string;
  onNavigate: (path: string) => void;
}

interface FileItemProps {
  path: string;
  name: string;
  isFolder?: boolean;
  currentFolderPath: string;
  onNavigate?: (path: string) => void;
}

function getFileIcon(name: string) {
  const t = getFileType(name);
  if (t === "image") return <Image className="h-8 w-8 text-green-500" />;
  if (t === "video") return <Video className="h-8 w-8 text-blue-500" />;
  if (t === "pdf") return <FileText className="h-8 w-8 text-red-500" />;
  if (t === "document") return <FileText className="h-8 w-8 text-orange-500" />;
  return <File className="h-8 w-8 text-muted-foreground" />;
}

function getFileTypeLabel(name: string): string {
  const t = getFileType(name);
  if (t === "image") return "Image";
  if (t === "video") return "Video";
  if (t === "pdf") return "PDF Document";
  if (t === "document") return "Document";
  return "File";
}

function canPreview(name: string): boolean {
  const t = getFileType(name);
  return t === "image" || t === "video" || t === "pdf" || t === "document";
}

// Generic image placeholder rendered when thumbnail fails to load
function ImagePlaceholder() {
  return (
    <div className="w-12 h-12 bg-muted rounded border flex items-center justify-center">
      <Image className="h-6 w-6 text-muted-foreground" />
    </div>
  );
}

function FileItem({
  path,
  name,
  isFolder = false,
  currentFolderPath,
  onNavigate,
}: FileItemProps) {
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showMediaViewer, setShowMediaViewer] = useState(false);
  const [showMoveDialog, setShowMoveDialog] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [imgBroken, setImgBroken] = useState(false);

  const {
    data: fileUrl,
    isLoading: isLoadingUrl,
    error: urlError,
  } = useFileUrl(isFolder ? "" : path);
  const { useDeleteFile, useDeleteFolder } = useFileQueries();

  const deleteFileMutation = useDeleteFile();
  const deleteFolderMutation = useDeleteFolder();

  const handleDownload = async () => {
    if (isFolder || !fileUrl) return;
    setIsDownloading(true);
    try {
      const response = await fetch(fileUrl);
      if (!response.ok)
        throw new Error(`Failed to fetch file: ${response.statusText}`);

      const blob = await response.blob();
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = name;
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(downloadUrl);
      toast.success(`Downloaded ${name}`);
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Unknown error occurred";
      toast.error(`Download failed: ${msg}`);
    } finally {
      setIsDownloading(false);
    }
  };

  const handleDelete = async () => {
    try {
      if (isFolder) {
        await deleteFolderMutation.mutateAsync(path);
        toast.success(
          `Folder "${name}" and all its contents have been permanently deleted`,
        );
      } else {
        await deleteFileMutation.mutateAsync({
          filePath: path,
          folderPath: currentFolderPath,
        });
        toast.success(`File "${name}" has been permanently deleted`);
      }
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Unknown error occurred";
      toast.error(`Delete failed: ${msg}`);
    } finally {
      setShowDeleteDialog(false);
    }
  };

  const handleClick = () => {
    if (isFolder && onNavigate) {
      onNavigate(normalizePath(path));
    } else if (!isFolder && canPreview(name)) {
      setShowMediaViewer(true);
    }
  };

  const isDeleting =
    deleteFileMutation.isPending || deleteFolderMutation.isPending;
  const canDownload = !isFolder && !!fileUrl && !isLoadingUrl && !urlError;
  const fileType = getFileType(name);

  return (
    <>
      <Card className="hover:shadow-md transition-shadow">
        <CardContent className="p-4">
          <div className="flex items-center justify-between">
            <div
              className={`flex items-center gap-3 flex-1 ${
                isFolder || canPreview(name)
                  ? "cursor-pointer hover:opacity-80"
                  : ""
              }`}
              onClick={handleClick}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") handleClick();
              }}
              role={isFolder || canPreview(name) ? "button" : undefined}
              tabIndex={isFolder || canPreview(name) ? 0 : undefined}
            >
              {isFolder ? (
                <Folder className="h-8 w-8 text-primary" />
              ) : (
                getFileIcon(name)
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="font-medium truncate" title={name}>
                    {name}
                  </p>
                  {!isFolder && (
                    <Badge
                      variant="outline"
                      className="flex items-center gap-1 text-xs"
                    >
                      <Shield className="h-3 w-3 text-green-500" />
                      Encrypted
                    </Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">
                  {isFolder ? "Folder" : getFileTypeLabel(name)}
                </p>
              </div>
            </div>

            {/* Thumbnail / preview indicator */}
            {!isFolder && canPreview(name) && (
              <button
                type="button"
                className="mr-2 cursor-pointer bg-transparent border-0 p-0"
                onClick={handleClick}
                aria-label={`Preview ${name}`}
              >
                {fileType === "image" && fileUrl && !imgBroken ? (
                  <img
                    src={fileUrl}
                    alt={name}
                    className="w-12 h-12 object-cover rounded border"
                    onError={() => setImgBroken(true)}
                  />
                ) : fileType === "image" ? (
                  <ImagePlaceholder />
                ) : (
                  <div className="w-12 h-12 bg-muted rounded border flex items-center justify-center">
                    {fileType === "video" && (
                      <Video className="h-6 w-6 text-blue-500" />
                    )}
                    {fileType === "pdf" && (
                      <FileText className="h-6 w-6 text-red-500" />
                    )}
                    {fileType === "document" && (
                      <FileText className="h-6 w-6 text-orange-500" />
                    )}
                  </div>
                )}
              </button>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={isDeleting}
                  data-ocid="file.item.dropdown"
                >
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {isFolder ? (
                  <DropdownMenuItem onClick={handleClick}>
                    <FolderOpen className="mr-2 h-4 w-4" />
                    Open
                  </DropdownMenuItem>
                ) : (
                  <>
                    {canPreview(name) && (
                      <DropdownMenuItem
                        onClick={() => setShowMediaViewer(true)}
                      >
                        <Eye className="mr-2 h-4 w-4" />
                        Preview
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      onClick={handleDownload}
                      disabled={!canDownload || isDownloading}
                    >
                      <Download className="mr-2 h-4 w-4" />
                      {isDownloading
                        ? "Downloading..."
                        : isLoadingUrl
                          ? "Loading..."
                          : "Download"}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setShowMoveDialog(true)}>
                      <Move className="mr-2 h-4 w-4" />
                      Move
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuItem
                  onClick={() => setShowDeleteDialog(true)}
                  className="text-destructive"
                  disabled={isDeleting}
                  data-ocid="file.delete_button"
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  {isDeleting ? "Deleting..." : "Delete"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </CardContent>
      </Card>

      {!isFolder && (
        <MediaViewer
          filePath={path}
          fileName={name}
          isOpen={showMediaViewer}
          onClose={() => setShowMediaViewer(false)}
          onMove={() => {
            setShowMediaViewer(false);
            setShowMoveDialog(true);
          }}
        />
      )}

      {!isFolder && (
        <MoveFileDialog
          isOpen={showMoveDialog}
          onClose={() => setShowMoveDialog(false)}
          filePath={path}
          fileName={name}
          currentFolderPath={currentFolderPath}
        />
      )}

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent data-ocid="file.delete.dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {isFolder ? "Folder" : "Encrypted File"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to permanently delete "{name}"? This action
              cannot be undone.
              {isFolder &&
                " All files and subfolders within this folder will also be permanently deleted."}
              {!isFolder &&
                " The encrypted file will be completely removed from your personal vault."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={isDeleting}
              data-ocid="file.delete.cancel_button"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={isDeleting}
              data-ocid="file.delete.confirm_button"
            >
              {isDeleting ? "Deleting..." : "Delete Permanently"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function FileList({
  folderData,
  currentPath,
  onNavigate,
}: FileListProps) {
  if (!folderData) {
    return (
      <div className="text-center py-12" data-ocid="filelist.empty_state">
        <div className="flex flex-col items-center gap-4">
          <AlertCircle className="h-12 w-12 text-muted-foreground" />
          <div>
            <h3 className="text-lg font-medium mb-2">Folder not found</h3>
            <p className="text-muted-foreground mb-4">
              This folder doesn&apos;t exist in your personal vault or there was
              an error loading it.
            </p>
            <Button
              variant="outline"
              onClick={() => onNavigate("")}
              className="flex items-center gap-2"
              data-ocid="filelist.go_home_button"
            >
              <Folder className="h-4 w-4" />
              Go to Home
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const hasContent =
    folderData.subfolders.length > 0 || folderData.files.length > 0;

  if (!hasContent) {
    return (
      <div className="text-center py-12" data-ocid="filelist.empty_state">
        <FolderOpen className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
        <h3 className="text-lg font-medium mb-2">Folder is empty</h3>
        <p className="text-muted-foreground mb-4">
          Upload files or create folders to organize your personal vault.
        </p>
        <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Shield className="h-4 w-4 text-green-500" />
          <span>All files are encrypted for maximum privacy</span>
        </div>
      </div>
    );
  }

  const sortedSubfolders = [...folderData.subfolders].sort((a, b) => {
    const na = a.split("/").pop() ?? a;
    const nb = b.split("/").pop() ?? b;
    return na.localeCompare(nb);
  });

  const sortedFiles = [...folderData.files].sort((a, b) => {
    const na = a.split("/").pop() ?? a;
    const nb = b.split("/").pop() ?? b;
    return na.localeCompare(nb);
  });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {sortedSubfolders.map((folderPath, idx) => {
          const folderName = folderPath.split("/").pop() ?? folderPath;
          return (
            <FileItem
              key={folderPath}
              path={folderPath}
              name={folderName}
              isFolder={true}
              currentFolderPath={currentPath}
              onNavigate={onNavigate}
              data-ocid={`filelist.folder.item.${idx + 1}`}
            />
          );
        })}

        {sortedFiles.map((filePath, idx) => {
          const fileName = filePath.split("/").pop() ?? filePath;
          return (
            <FileItem
              key={filePath}
              path={filePath}
              name={fileName}
              isFolder={false}
              currentFolderPath={currentPath}
              data-ocid={`filelist.file.item.${idx + 1}`}
            />
          );
        })}
      </div>

      {folderData.files.length > 0 && (
        <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground pt-4 border-t">
          <Shield className="h-4 w-4 text-green-500" />
          <span>
            All {folderData.files.length} file
            {folderData.files.length !== 1 ? "s" : ""} encrypted with end-to-end
            encryption
          </span>
        </div>
      )}
    </div>
  );
}
