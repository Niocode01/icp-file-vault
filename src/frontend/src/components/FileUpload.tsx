import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Shield, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useFileUpload } from "../blob-storage/FileStorage";
import { useActor } from "../hooks/useActor";
import { useInternetIdentity } from "../hooks/useInternetIdentity";
import { useFileQueries } from "../hooks/useQueries";
import { encryptFileToFile } from "../lib/encryption";
import { buildBlobPath, normalizePath } from "../lib/fileUtils";

interface FileUploadProps {
  currentPath: string;
}

export function FileUpload({ currentPath }: FileUploadProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [currentFileName, setCurrentFileName] = useState<string>("");
  const [encryptionStatus, setEncryptionStatus] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadAbortedRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const { uploadFile } = useFileUpload();
  const { useUploadFile } = useFileQueries();
  const { actor } = useActor();
  const { identity } = useInternetIdentity();
  const uploadFileMutation = useUploadFile();

  // Cleanup on unmount — abort any in-flight upload
  useEffect(() => {
    return () => {
      uploadAbortedRef.current = true;
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleFileSelect = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    handleUpload(files[0]);
  };

  const handleUpload = async (file: File) => {
    if (!identity) {
      toast.error("You must be logged in to upload files");
      return;
    }

    uploadAbortedRef.current = false;
    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    try {
      setIsUploading(true);
      setUploadProgress(0);
      setCurrentFileName(file.name);
      setEncryptionStatus("Encrypting file...");

      if (actor) {
        try {
          await actor.startUpload(file.name, BigInt(file.size));
        } catch (error) {
          console.error("Error starting upload tracking:", error);
        }
      }

      // Step 1: Encrypt — report smooth progress from 0% → 30% in multiple steps.
      // We simulate granular steps since Web Crypto doesn't emit sub-progress events.
      const ENCRYPT_STEPS = 10;
      let encryptStep = 0;

      // Run encryption in a tiny async loop to emit incremental progress
      const encryptedFile = await new Promise<File>((resolve, reject) => {
        // Kick off real encryption
        const encryptPromise = encryptFileToFile(file, identity.getPrincipal());

        // Emit simulated progress ticks during encryption
        const tickInterval = setInterval(
          () => {
            if (uploadAbortedRef.current) {
              clearInterval(tickInterval);
              return;
            }
            if (encryptStep < ENCRYPT_STEPS - 1) {
              encryptStep++;
              const pct = (encryptStep / ENCRYPT_STEPS) * 28; // up to 28%
              setUploadProgress(pct);
              setEncryptionStatus(
                `Encrypting: ${Math.round((encryptStep / ENCRYPT_STEPS) * 100)}%`,
              );
            }
          },
          Math.max(50, Math.min((file.size / 1_000_000) * 40, 300)),
        ); // adaptive tick speed

        encryptPromise
          .then((data) => {
            clearInterval(tickInterval);
            resolve(data);
          })
          .catch((err: unknown) => {
            clearInterval(tickInterval);
            reject(err);
          });
      });

      if (uploadAbortedRef.current) return;
      setUploadProgress(30);
      setEncryptionStatus("Uploading encrypted file...");

      const normalizedCurrentPath = normalizePath(currentPath);
      const filePath = buildBlobPath(normalizedCurrentPath, file.name);

      let lastReportedBytes = 0;
      const chunkReportThreshold = Math.max(Math.floor(file.size / 20), 50000);

      // Step 2: Upload — pass abort signal via a wrapper that checks abortControllerRef
      const result = await uploadFile(filePath, encryptedFile, (progress) => {
        if (uploadAbortedRef.current || abortController.signal.aborted) return;

        // Map upload progress (0–100%) into 30–99% of total bar
        const totalProgress = 30 + progress * 0.69;
        setUploadProgress(Math.min(Math.max(totalProgress, 30), 99));
        setEncryptionStatus(`Uploading: ${Math.round(progress)}%`);

        if (actor) {
          const currentBytes = Math.floor((progress / 100) * file.size);
          const bytesSinceLastReport = currentBytes - lastReportedBytes;
          if (bytesSinceLastReport >= chunkReportThreshold) {
            lastReportedBytes = currentBytes;
            actor
              .updateUploadProgress(file.name, BigInt(bytesSinceLastReport))
              .catch((err: unknown) => {
                console.error("Error updating backend progress:", err);
              });
          }
        }
      });

      if (uploadAbortedRef.current || abortController.signal.aborted) return;

      // Report final bytes
      if (actor) {
        try {
          const finalBytes = file.size - lastReportedBytes;
          if (finalBytes > 0) {
            await actor.updateUploadProgress(file.name, BigInt(finalBytes));
          }
        } catch (error) {
          console.error("Error updating final progress:", error);
        }
      }

      setUploadProgress(100);
      setEncryptionStatus("Finalizing...");

      await uploadFileMutation.mutateAsync({
        name: file.name,
        size: BigInt(file.size),
        folderPath: normalizedCurrentPath,
      });

      if (actor) {
        try {
          await actor.completeUpload(file.name);
        } catch (error) {
          console.error("Error completing upload tracking:", error);
        }
      }

      // Suppress unused variable warning — result is used for side-effects in storageClient
      void result;

      toast.success(
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-green-500" />
          <span>{file.name} uploaded and encrypted successfully</span>
        </div>,
      );
    } catch (error) {
      // Intentional abort — don't show error toast
      if (
        uploadAbortedRef.current ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        return;
      }
      console.error("Upload failed:", error);
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error occurred";
      toast.error(`Upload failed: ${errorMessage}`);

      if (actor && currentFileName) {
        try {
          await actor.completeUpload(currentFileName);
        } catch (err) {
          console.error("Error cleaning up upload tracking:", err);
        }
      }
    } finally {
      setUploadProgress(null);
      setIsUploading(false);
      setCurrentFileName("");
      setEncryptionStatus("");
      abortControllerRef.current = null;
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };
  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    handleFileSelect(e.dataTransfer.files);
  };

  const handleCancel = async () => {
    // Abort the in-flight upload request
    uploadAbortedRef.current = true;
    abortControllerRef.current?.abort();

    if (currentFileName && actor) {
      try {
        await actor.completeUpload(currentFileName);
      } catch (error) {
        console.error("Error cleaning up on cancel:", error);
      }
    }

    setUploadProgress(null);
    setIsUploading(false);
    setCurrentFileName("");
    setEncryptionStatus("");
    if (fileInputRef.current) fileInputRef.current.value = "";

    toast.info("Upload cancelled");
  };

  if (uploadProgress !== null) {
    const displayProgress = Math.round(uploadProgress);
    return (
      <div className="flex items-center gap-3 min-w-[300px]">
        <div className="flex-1">
          <div className="flex items-center justify-between text-sm mb-1">
            <div className="flex items-center gap-2 truncate max-w-[200px]">
              <Shield className="h-3 w-3 text-green-500 flex-shrink-0" />
              <span className="truncate" title={currentFileName}>
                {currentFileName}
              </span>
            </div>
            <span className="font-medium text-primary flex-shrink-0">
              {displayProgress}%
            </span>
          </div>
          <Progress value={uploadProgress} className="h-2 mb-1" />
          <p className="text-xs text-muted-foreground">{encryptionStatus}</p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={handleCancel}
          className="h-8 w-8 flex-shrink-0"
          disabled={uploadFileMutation.isPending}
          title="Cancel upload"
          aria-label="Cancel upload"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <div
      className={`relative ${isDragging ? "opacity-50" : ""}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        onChange={(e) => handleFileSelect(e.target.files)}
        disabled={isUploading || uploadFileMutation.isPending}
        accept="*/*"
      />
      <Button
        onClick={() => fileInputRef.current?.click()}
        disabled={isUploading || uploadFileMutation.isPending}
        className="flex items-center gap-2"
      >
        <Upload className="h-4 w-4" />
        {isUploading || uploadFileMutation.isPending
          ? "Uploading..."
          : "Upload File"}
        <Shield className="h-3 w-3 text-green-400" />
      </Button>
      {isDragging && (
        <div className="absolute inset-0 bg-primary/10 border-2 border-dashed border-primary rounded-md flex items-center justify-center z-10">
          <p className="text-primary font-medium">Drop file here</p>
        </div>
      )}
    </div>
  );
}
