import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  Move,
  Shield,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useFileUrl } from "../blob-storage/FileStorage";
import { useInternetIdentity } from "../hooks/useInternetIdentity";
import { decryptFileToBlob, getMimeType } from "../lib/encryption";

interface MediaViewerProps {
  filePath: string;
  fileName: string;
  isOpen: boolean;
  onClose: () => void;
  onMove?: () => void;
}

// Cache: filePath → decrypted blob URL (persists across opens, cleared on unmount)
const blobUrlCache = new Map<string, string>();

export function MediaViewer({
  filePath,
  fileName,
  isOpen,
  onClose,
  onMove,
}: MediaViewerProps) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [decryptedUrl, setDecryptedUrl] = useState<string | null>(null);
  const [imageLoading, setImageLoading] = useState(true);
  const [imageError, setImageError] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(true);
  const [pdfError, setPdfError] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [pdfScale, setPdfScale] = useState(1.0);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const loadTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  // Track which URLs were created by this component instance (for cleanup)
  const ownedUrlsRef = useRef<Set<string>>(new Set());

  const {
    data: encryptedFileUrl,
    isLoading,
    error: urlError,
  } = useFileUrl(filePath);
  const { identity } = useInternetIdentity();

  // Cleanup all owned blob URLs on unmount
  useEffect(() => {
    return () => {
      for (const url of ownedUrlsRef.current) {
        for (const [key, cachedUrl] of blobUrlCache) {
          if (cachedUrl === url) blobUrlCache.delete(key);
        }
        URL.revokeObjectURL(url);
      }
      ownedUrlsRef.current.clear();
      if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current);
    };
  }, []);

  // Reset display state when dialog opens/closes or file changes
  useEffect(() => {
    if (isOpen) {
      setImageLoading(true);
      setImageError(false);
      setPdfLoading(true);
      setPdfError(false);
      setCurrentPage(1);
      setTotalPages(null);
      setPdfScale(1.0);
      if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current);

      // Use cached URL if available
      const cached = blobUrlCache.get(filePath);
      if (cached) {
        setDecryptedUrl(cached);
        setIsDecrypting(false);
      } else {
        setDecryptedUrl(null);
        setIsDecrypting(false);
      }
    } else {
      if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current);
    }
  }, [isOpen, filePath]);

  // Decrypt file when encrypted URL is available and not already cached
  useEffect(() => {
    if (
      encryptedFileUrl &&
      identity &&
      isOpen &&
      !decryptedUrl &&
      !isDecrypting
    ) {
      decryptFile();
    }
  }, [encryptedFileUrl, identity, isOpen, decryptedUrl, isDecrypting]);

  const decryptFile = useCallback(async () => {
    if (!encryptedFileUrl || !identity) return;

    // Double-check cache
    const cached = blobUrlCache.get(filePath);
    if (cached) {
      setDecryptedUrl(cached);
      return;
    }

    setIsDecrypting(true);
    try {
      const response = await fetch(encryptedFileUrl);
      if (!response.ok) throw new Error("Failed to fetch encrypted file");

      const encryptedData = new Uint8Array(await response.arrayBuffer());
      const mimeType = getMimeType(fileName);
      const decryptedBlob = await decryptFileToBlob(
        encryptedData,
        mimeType,
        identity.getPrincipal(),
        () => {},
      );

      const url = URL.createObjectURL(decryptedBlob);
      blobUrlCache.set(filePath, url);
      ownedUrlsRef.current.add(url);
      setDecryptedUrl(url);
    } catch (error) {
      console.error("Decryption failed:", error);
      toast.error(
        "Failed to decrypt file. The file may be corrupted or you may not have permission to access it.",
      );
      setImageError(true);
      setPdfError(true);
    } finally {
      setIsDecrypting(false);
    }
  }, [encryptedFileUrl, identity, filePath, fileName]);

  // Load PDF page count using pdf.js when decrypted URL is ready
  useEffect(() => {
    if (!decryptedUrl || getFileType(fileName) !== "pdf" || !isOpen) return;

    let cancelled = false;
    (async () => {
      try {
        // Dynamically load pdf.js only when needed
        const pdfjsLib = await import("pdfjs-dist");
        pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`;
        const loadingTask = pdfjsLib.getDocument(decryptedUrl);
        const pdf = await loadingTask.promise;
        if (!cancelled) setTotalPages(pdf.numPages);
      } catch {
        // Non-fatal — controls will just hide total
        if (!cancelled) setTotalPages(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [decryptedUrl, fileName, isOpen]);

  // PDF loading timeout
  useEffect(() => {
    if (
      decryptedUrl &&
      getFileType(fileName) === "pdf" &&
      isOpen &&
      pdfLoading
    ) {
      loadTimeoutRef.current = setTimeout(() => {
        if (pdfLoading) setPdfLoading(false);
      }, 10000);
    }
    return () => {
      if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current);
    };
  }, [decryptedUrl, fileName, isOpen, pdfLoading]);

  const getFileType = (
    name: string,
  ): "image" | "video" | "pdf" | "document" | "other" => {
    const ext = name.split(".").pop()?.toLowerCase();
    if (["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp"].includes(ext || ""))
      return "image";
    if (["mp4", "webm", "mov", "avi", "mkv", "wmv"].includes(ext || ""))
      return "video";
    if (ext === "pdf") return "pdf";
    if (["doc", "docx", "txt", "rtf"].includes(ext || "")) return "document";
    return "other";
  };

  const handleDownload = async () => {
    if (!decryptedUrl) return;
    setIsDownloading(true);
    try {
      const response = await fetch(decryptedUrl);
      if (!response.ok)
        throw new Error(`Failed to fetch file: ${response.statusText}`);
      const blob = await response.blob();
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = fileName;
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(downloadUrl);
      toast.success(`Downloaded ${fileName}`);
    } catch (error) {
      console.error("Download failed:", error);
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error occurred";
      toast.error(`Download failed: ${errorMessage}`);
    } finally {
      setIsDownloading(false);
    }
  };

  const handleImageLoad = () => {
    setImageLoading(false);
    setImageError(false);
  };
  const handleImageError = () => {
    setImageLoading(false);
    setImageError(true);
    toast.error("Failed to load image");
  };
  const handlePdfLoad = () => {
    if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current);
    setPdfLoading(false);
    setPdfError(false);
  };
  const handlePdfError = () => {
    if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current);
    setPdfLoading(false);
    setPdfError(true);
  };
  const handleZoomIn = () => setPdfScale((prev) => Math.min(prev + 0.25, 3.0));
  const handleZoomOut = () => setPdfScale((prev) => Math.max(prev - 0.25, 0.5));
  const handlePreviousPage = () =>
    setCurrentPage((prev) => Math.max(prev - 1, 1));
  const handleNextPage = () =>
    setCurrentPage((prev) => Math.min(prev + 1, totalPages ?? prev + 1));

  const fileType = getFileType(fileName);

  if (urlError && !isLoading) {
    return (
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>File Not Available</DialogTitle>
          </DialogHeader>
          <div className="text-center py-8">
            <p className="text-muted-foreground mb-4">
              This file is no longer available. It may have been deleted or
              moved.
            </p>
            <Button onClick={onClose}>Close</Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-6xl max-h-[95vh] p-0 overflow-hidden flex flex-col">
        <DialogHeader className="p-6 pb-4 border-b flex-shrink-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <DialogTitle className="truncate pr-4 text-lg font-semibold">
                {fileName}
              </DialogTitle>
              <Badge
                variant="outline"
                className="flex items-center gap-1 flex-shrink-0"
              >
                <Shield className="h-3 w-3 text-green-500" />
                Encrypted
              </Badge>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              {/* PDF Controls */}
              {fileType === "pdf" &&
                !pdfError &&
                !pdfLoading &&
                decryptedUrl && (
                  <div className="flex items-center gap-2 mr-4">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handlePreviousPage}
                      disabled={currentPage <= 1}
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <span className="text-sm text-muted-foreground px-2">
                      Page {currentPage}
                      {totalPages ? ` of ${totalPages}` : ""}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleNextPage}
                      disabled={
                        totalPages !== null && currentPage >= totalPages
                      }
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                    <div className="w-px h-6 bg-border mx-2" />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleZoomOut}
                      disabled={pdfScale <= 0.5}
                    >
                      <ZoomOut className="h-4 w-4" />
                    </Button>
                    <span className="text-sm text-muted-foreground px-2">
                      {Math.round(pdfScale * 100)}%
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleZoomIn}
                      disabled={pdfScale >= 3.0}
                    >
                      <ZoomIn className="h-4 w-4" />
                    </Button>
                  </div>
                )}

              {onMove && (
                <Button variant="outline" size="sm" onClick={onMove}>
                  <Move className="h-4 w-4 mr-2" />
                  Move
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownload}
                disabled={
                  !decryptedUrl || isDownloading || isLoading || isDecrypting
                }
              >
                {isDownloading ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Download className="h-4 w-4 mr-2" />
                )}
                {isDownloading ? "Downloading..." : "Download"}
              </Button>
              <Button variant="ghost" size="sm" onClick={onClose}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-auto">
          {isLoading || isDecrypting ? (
            <div className="flex items-center justify-center h-full min-h-[400px]">
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                <p className="text-sm text-muted-foreground">
                  {isDecrypting ? "Decrypting file..." : "Loading file..."}
                </p>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Shield className="h-3 w-3 text-green-500" />
                  <span>End-to-end encrypted</span>
                </div>
              </div>
            </div>
          ) : !decryptedUrl ? (
            <div className="flex items-center justify-center h-full min-h-[400px] text-muted-foreground">
              <div className="text-center">
                <p className="text-lg mb-2">Unable to load file</p>
                <p className="text-sm">
                  The file may be corrupted or unavailable
                </p>
              </div>
            </div>
          ) : fileType === "image" ? (
            <div className="relative w-full h-full flex items-center justify-center p-6 min-h-[400px]">
              {imageLoading && !imageError && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="flex flex-col items-center gap-3">
                    <Loader2 className="h-8 w-8 animate-spin text-primary" />
                    <p className="text-sm text-muted-foreground">
                      Loading image...
                    </p>
                  </div>
                </div>
              )}
              {imageError ? (
                <div className="flex items-center justify-center text-muted-foreground">
                  <div className="text-center">
                    <p className="text-lg mb-2">Failed to load image</p>
                    <p className="text-sm mb-4">
                      The image format may not be supported
                    </p>
                    <Button
                      onClick={handleDownload}
                      disabled={isDownloading}
                      variant="outline"
                    >
                      <Download className="h-4 w-4 mr-2" />
                      Download File
                    </Button>
                  </div>
                </div>
              ) : (
                <img
                  src={decryptedUrl}
                  alt={fileName}
                  className={`max-w-full max-h-[calc(95vh-120px)] w-auto h-auto object-contain rounded-lg shadow-lg transition-opacity duration-200 ${
                    imageLoading ? "opacity-0" : "opacity-100"
                  }`}
                  onLoad={handleImageLoad}
                  onError={handleImageError}
                  style={{ display: imageLoading ? "none" : "block" }}
                />
              )}
            </div>
          ) : fileType === "video" ? (
            <div className="flex items-center justify-center p-6 h-full min-h-[400px]">
              <video
                src={decryptedUrl}
                controls
                className="max-w-full max-h-[calc(95vh-120px)] rounded-lg shadow-lg"
                onError={() => toast.error("Failed to load video")}
                preload="metadata"
              >
                <track kind="captions" />
                Your browser does not support the video tag.
              </video>
            </div>
          ) : fileType === "pdf" ? (
            <div className="flex items-center justify-center p-6 h-full min-h-[400px] bg-muted/30 relative">
              {pdfLoading && (
                <div className="absolute inset-0 flex items-center justify-center z-10 bg-background/80">
                  <div className="flex flex-col items-center gap-3">
                    <Loader2 className="h-8 w-8 animate-spin text-primary" />
                    <p className="text-sm text-muted-foreground">
                      Loading PDF document...
                    </p>
                  </div>
                </div>
              )}
              {pdfError ? (
                <div className="flex items-center justify-center text-muted-foreground">
                  <div className="text-center">
                    <div className="mb-4">
                      <div className="w-16 h-16 mx-auto mb-3 bg-destructive/10 rounded-lg flex items-center justify-center">
                        <FileText className="w-8 h-8 text-destructive" />
                      </div>
                    </div>
                    <p className="text-lg mb-2">Failed to load PDF</p>
                    <p className="text-sm mb-4 text-muted-foreground">
                      The PDF document may be corrupted, password-protected, or
                      your browser doesn't support PDF viewing.
                    </p>
                    <div className="flex gap-2 justify-center">
                      <Button
                        onClick={handleDownload}
                        disabled={isDownloading}
                        variant="outline"
                      >
                        <Download className="h-4 w-4 mr-2" />
                        {isDownloading ? "Downloading..." : "Download File"}
                      </Button>
                      <Button
                        onClick={() => window.open(decryptedUrl, "_blank")}
                        variant="outline"
                      >
                        Open in New Tab
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="w-full max-w-5xl relative">
                  <iframe
                    ref={iframeRef}
                    src={`${decryptedUrl}#page=${currentPage}&zoom=${Math.round(pdfScale * 100)}`}
                    className="w-full h-[75vh] border border-border rounded-lg shadow-lg bg-background"
                    onLoad={handlePdfLoad}
                    onError={handlePdfError}
                    title={`PDF Viewer - ${fileName}`}
                    style={{ minHeight: "600px" }}
                  />
                  <div className="absolute top-4 right-4 z-10">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => window.open(decryptedUrl, "_blank")}
                      className="bg-card/90 backdrop-blur-sm border-border"
                    >
                      Open in New Tab
                    </Button>
                  </div>
                  <div className="mt-4 text-center">
                    <p className="text-sm text-muted-foreground">
                      If the PDF doesn't display correctly, try opening it in a
                      new tab or downloading it.
                    </p>
                  </div>
                </div>
              )}
            </div>
          ) : fileType === "document" ? (
            <div className="flex items-center justify-center h-full min-h-[400px] text-muted-foreground">
              <div className="text-center max-w-md">
                <div className="mb-4">
                  <div className="w-16 h-16 mx-auto mb-3 bg-accent rounded-lg flex items-center justify-center">
                    <svg
                      aria-hidden="true"
                      role="img"
                      className="w-8 h-8 text-accent-foreground"
                      fill="currentColor"
                      viewBox="0 0 20 20"
                    >
                      <title>Document file</title>
                      <path
                        fillRule="evenodd"
                        d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4zm2 6a1 1 0 011-1h6a1 1 0 110 2H7a1 1 0 01-1-1zm1 3a1 1 0 100 2h6a1 1 0 100-2H7z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </div>
                </div>
                <p className="text-lg mb-2 text-foreground">Document Preview</p>
                <p className="text-sm mb-4 text-muted-foreground">
                  {fileName.toLowerCase().endsWith(".doc") ||
                  fileName.toLowerCase().endsWith(".docx")
                    ? "Word document preview is not supported in the browser. Please download the file to view its contents."
                    : "This document type cannot be previewed directly in the browser."}
                </p>
                <div className="flex gap-2 justify-center">
                  <Button onClick={handleDownload} disabled={isDownloading}>
                    {isDownloading ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4 mr-2" />
                    )}
                    {isDownloading ? "Downloading..." : "Download File"}
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center h-full min-h-[400px] text-muted-foreground">
              <div className="text-center">
                <div className="mb-4">
                  <div className="w-16 h-16 mx-auto mb-3 bg-muted rounded-lg flex items-center justify-center">
                    <svg
                      aria-hidden="true"
                      role="img"
                      className="w-8 h-8"
                      fill="currentColor"
                      viewBox="0 0 20 20"
                    >
                      <title>File</title>
                      <path
                        fillRule="evenodd"
                        d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4zm2 6a1 1 0 011-1h6a1 1 0 110 2H7a1 1 0 01-1-1zm1 3a1 1 0 100 2h6a1 1 0 100-2H7z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </div>
                </div>
                <p className="text-lg mb-2">Preview not available</p>
                <p className="text-sm mb-4 text-muted-foreground">
                  This file type cannot be previewed in the browser
                </p>
                <Button onClick={handleDownload} disabled={isDownloading}>
                  {isDownloading ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4 mr-2" />
                  )}
                  {isDownloading ? "Downloading..." : "Download File"}
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
