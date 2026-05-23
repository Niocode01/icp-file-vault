import { Button } from "@/components/ui/button";
import { useQueryClient } from "@tanstack/react-query";
import { FolderPlus, RefreshCw } from "lucide-react";
import { useState } from "react";
import { CreateFolderDialog } from "../components/CreateFolderDialog";
import { FileList } from "../components/FileList";
import { FileUpload } from "../components/FileUpload";
import { FolderNavigation } from "../components/FolderNavigation";
import { Header } from "../components/Header";
import { useInternetIdentity } from "../hooks/useInternetIdentity";
import { useFileQueries } from "../hooks/useQueries";

// Helper function to normalize paths consistently
function normalizePath(path: string): string {
  if (!path || path === "/" || path === "") return "";
  // Remove leading and trailing slashes
  const cleaned = path.replace(/^\/+|\/+$/g, "");
  return cleaned;
}

// Helper function to convert internal path to display path
function toDisplayPath(path: string): string {
  const normalized = normalizePath(path);
  return normalized === "" ? "/" : `/${normalized}`;
}

export function FileBrowserPage() {
  const { identity } = useInternetIdentity();
  const [currentPath, setCurrentPath] = useState("");
  const [showCreateFolder, setShowCreateFolder] = useState(false);
  const { useFolderContents } = useFileQueries();
  const queryClient = useQueryClient();

  const {
    data: folderData,
    isLoading,
    refetch,
    isRefetching,
    error,
  } = useFolderContents(currentPath);

  const handleRefresh = async () => {
    // Comprehensive cache invalidation for fresh data
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["folder-contents"] }),
      queryClient.invalidateQueries({ queryKey: ["all-folders"] }),
      queryClient.invalidateQueries({ queryKey: ["file-url"] }),
      queryClient.invalidateQueries({ queryKey: ["file-reference"] }),
    ]);

    // Force refetch current folder
    await refetch();
  };

  const handleNavigate = (newPath: string) => {
    const normalizedNewPath = normalizePath(newPath);
    setCurrentPath(normalizedNewPath);
  };

  if (!identity) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-2xl font-bold mb-4">Authentication Required</h2>
          <p className="text-muted-foreground">
            Please log in to access your personal file vault.
          </p>
        </div>
      </div>
    );
  }

  const displayPath = toDisplayPath(currentPath);

  return (
    <div className="min-h-screen bg-background">
      <Header />

      <main className="container mx-auto px-4 py-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">My Personal Vault</h1>
            <p className="text-muted-foreground">
              Your secure, private file storage space
            </p>
          </div>

          <div className="flex gap-2">
            <Button
              variant="outline"
              size="icon"
              onClick={handleRefresh}
              disabled={isRefetching}
              title="Refresh"
            >
              <RefreshCw
                className={`h-4 w-4 ${isRefetching ? "animate-spin" : ""}`}
              />
            </Button>
            <Button variant="outline" onClick={() => setShowCreateFolder(true)}>
              <FolderPlus className="h-4 w-4 mr-2" />
              New Folder
            </Button>
            <FileUpload currentPath={currentPath} />
          </div>
        </div>

        <FolderNavigation
          currentPath={displayPath}
          onNavigate={handleNavigate}
        />

        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <div className="text-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-4" />
              <p className="text-muted-foreground">Loading your files...</p>
            </div>
          </div>
        ) : error ? (
          <div className="text-center py-12">
            <div className="text-destructive mb-4">
              <p className="text-lg font-medium">Error loading folder</p>
              <p className="text-sm text-muted-foreground">
                {error instanceof Error
                  ? error.message
                  : "An unknown error occurred"}
              </p>
            </div>
            <Button onClick={handleRefresh} variant="outline">
              <RefreshCw className="h-4 w-4 mr-2" />
              Try Again
            </Button>
          </div>
        ) : (
          <FileList
            folderData={folderData}
            currentPath={currentPath}
            onNavigate={handleNavigate}
          />
        )}

        <CreateFolderDialog
          open={showCreateFolder}
          onOpenChange={setShowCreateFolder}
          currentPath={currentPath}
        />
      </main>
    </div>
  );
}
