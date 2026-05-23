import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { ChevronRight, Home } from "lucide-react";

interface FolderNavigationProps {
  currentPath: string;
  onNavigate: (path: string) => void;
}

// Helper function to normalize paths consistently
function normalizePath(path: string): string {
  if (!path || path === "/" || path === "") return "";
  // Remove leading and trailing slashes
  const cleaned = path.replace(/^\/+|\/+$/g, "");
  return cleaned;
}

export function FolderNavigation({
  currentPath,
  onNavigate,
}: FolderNavigationProps) {
  // Convert display path to internal path
  const internalPath = normalizePath(currentPath);
  const pathParts =
    internalPath === "" ? [] : internalPath.split("/").filter(Boolean);

  const buildPath = (index: number) => {
    if (index === -1) return "";
    return pathParts.slice(0, index + 1).join("/");
  };

  const handleNavigate = (path: string) => {
    onNavigate(normalizePath(path));
  };

  return (
    <div className="flex items-center gap-2">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            {internalPath === "" ? (
              <BreadcrumbPage className="flex items-center gap-1">
                <Home className="h-4 w-4" />
                Home
              </BreadcrumbPage>
            ) : (
              <BreadcrumbLink
                onClick={() => handleNavigate("")}
                className="flex items-center gap-1 cursor-pointer hover:text-foreground"
              >
                <Home className="h-4 w-4" />
                Home
              </BreadcrumbLink>
            )}
          </BreadcrumbItem>

          {pathParts.map((part, index) => (
            <div
              key={pathParts.slice(0, index + 1).join("/")}
              className="flex items-center"
            >
              <BreadcrumbSeparator>
                <ChevronRight className="h-4 w-4" />
              </BreadcrumbSeparator>
              <BreadcrumbItem>
                {index === pathParts.length - 1 ? (
                  <BreadcrumbPage>{part}</BreadcrumbPage>
                ) : (
                  <BreadcrumbLink
                    onClick={() => handleNavigate(buildPath(index))}
                    className="cursor-pointer hover:text-foreground"
                  >
                    {part}
                  </BreadcrumbLink>
                )}
              </BreadcrumbItem>
            </div>
          ))}
        </BreadcrumbList>
      </Breadcrumb>
    </div>
  );
}
