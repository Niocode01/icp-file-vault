import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useState } from "react";
import { toast } from "sonner";
import { useFileQueries } from "../hooks/useQueries";

interface CreateFolderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentPath: string;
}

// Helper function to convert internal path to display path
function toDisplayPath(path: string): string {
  if (!path || path === "") return "the root directory";
  return `/${path}`;
}

export function CreateFolderDialog({
  open,
  onOpenChange,
  currentPath,
}: CreateFolderDialogProps) {
  const [folderName, setFolderName] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const { useCreateFolder } = useFileQueries();
  const createFolderMutation = useCreateFolder();

  const validateFolderName = (name: string): string | null => {
    const trimmedName = name.trim();

    if (!trimmedName) {
      return "Please enter a folder name";
    }

    if (trimmedName.includes("/") || trimmedName.includes("\\")) {
      return "Folder name cannot contain / or \\ characters";
    }

    if (trimmedName.length > 50) {
      return "Folder name must be 50 characters or less";
    }

    // Check for reserved names
    const reservedNames = [
      ".",
      "..",
      "CON",
      "PRN",
      "AUX",
      "NUL",
      "COM1",
      "COM2",
      "COM3",
      "COM4",
      "COM5",
      "COM6",
      "COM7",
      "COM8",
      "COM9",
      "LPT1",
      "LPT2",
      "LPT3",
      "LPT4",
      "LPT5",
      "LPT6",
      "LPT7",
      "LPT8",
      "LPT9",
    ];
    if (reservedNames.includes(trimmedName.toUpperCase())) {
      return "This folder name is reserved and cannot be used";
    }

    // Check for invalid characters
    const invalidChars = /[<>:"\\|?*]/;
    if (invalidChars.test(trimmedName)) {
      return "Folder name contains invalid characters";
    }

    return null;
  };

  const handleInputChange = (value: string) => {
    setFolderName(value);
    // Clear validation error when user starts typing
    if (validationError) {
      setValidationError(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const error = validateFolderName(folderName);
    if (error) {
      setValidationError(error);
      toast.error(error);
      return;
    }

    try {
      const trimmedName = folderName.trim();
      await createFolderMutation.mutateAsync({
        name: trimmedName,
        parentPath: currentPath,
      });

      const locationText = currentPath
        ? `in ${toDisplayPath(currentPath)}`
        : "in the root directory";
      toast.success(
        `Folder "${trimmedName}" created successfully ${locationText}`,
      );
      setFolderName("");
      setValidationError(null);
      onOpenChange(false);
    } catch (error) {
      console.error("Create folder failed:", error);
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error occurred";
      setValidationError(errorMessage);
      toast.error(`Failed to create folder: ${errorMessage}`);
    }
  };

  const handleOpenChange = (newOpen: boolean) => {
    if (!newOpen) {
      setFolderName("");
      setValidationError(null);
      createFolderMutation.reset();
    }
    onOpenChange(newOpen);
  };

  const currentValidationError =
    validationError || validateFolderName(folderName);
  const isValid = folderName.trim() && !currentValidationError;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Create New Folder</DialogTitle>
            <DialogDescription>
              Create a new folder in {toDisplayPath(currentPath)}.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="folder-name" className="text-right">
                Name
              </Label>
              <Input
                id="folder-name"
                value={folderName}
                onChange={(e) => handleInputChange(e.target.value)}
                placeholder="Enter folder name"
                className="col-span-3"
                autoFocus
                maxLength={50}
                disabled={createFolderMutation.isPending}
              />
            </div>
            {folderName && currentValidationError && (
              <div className="col-span-4 text-sm text-destructive ml-[25%]">
                {currentValidationError}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={createFolderMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={createFolderMutation.isPending || !isValid}
            >
              {createFolderMutation.isPending ? "Creating..." : "Create Folder"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
