import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FolderOpen, Lock, Shield, Upload } from "lucide-react";
import { useInternetIdentity } from "../hooks/useInternetIdentity";

export function LoginPage() {
  const { login, isLoggingIn } = useInternetIdentity();

  return (
    <div className="min-h-screen bg-gradient-to-br from-primary/5 via-background to-accent/5 flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-8">
        <div className="text-center">
          <div className="flex justify-center mb-6">
            <img
              src="/assets/IMG-20250930-WA0006.jpg"
              alt="CloudVaultX Logo"
              className="h-16 w-16 rounded-full object-cover shadow-lg"
            />
          </div>
          <h1 className="text-3xl font-bold tracking-tight">CloudVaultX</h1>
          <p className="text-muted-foreground mt-2">File Storage by Nebu®</p>
          <div className="flex items-center justify-center gap-2 mt-3">
            <Shield className="h-4 w-4 text-green-500" />
            <p className="text-sm text-muted-foreground">
              End-to-End Encrypted Storage
            </p>
          </div>
        </div>

        <Card>
          <CardHeader className="text-center">
            <CardTitle>Welcome Back</CardTitle>
            <CardDescription>
              Sign in to access your encrypted file storage
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid grid-cols-3 gap-4 text-center">
              <div className="space-y-2">
                <div className="p-2 bg-primary/10 rounded-lg mx-auto w-fit">
                  <Upload className="h-5 w-5 text-primary" />
                </div>
                <p className="text-xs text-muted-foreground">Upload Files</p>
              </div>
              <div className="space-y-2">
                <div className="p-2 bg-primary/10 rounded-lg mx-auto w-fit">
                  <FolderOpen className="h-5 w-5 text-primary" />
                </div>
                <p className="text-xs text-muted-foreground">Organize</p>
              </div>
              <div className="space-y-2">
                <div className="p-2 bg-green-500/10 rounded-lg mx-auto w-fit">
                  <Lock className="h-5 w-5 text-green-500" />
                </div>
                <p className="text-xs text-muted-foreground">Encrypted</p>
              </div>
            </div>

            <div className="bg-muted/50 rounded-lg p-4 space-y-2">
              <div className="flex items-start gap-3">
                <Shield className="h-5 w-5 text-green-500 flex-shrink-0 mt-0.5" />
                <div className="text-sm">
                  <p className="font-medium mb-1">Maximum Privacy Protection</p>
                  <p className="text-muted-foreground text-xs">
                    All files are encrypted in your browser before upload. Only
                    you can decrypt and access your data.
                  </p>
                </div>
              </div>
            </div>

            <Button
              onClick={login}
              disabled={isLoggingIn}
              className="w-full"
              size="lg"
            >
              {isLoggingIn ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                  Signing In...
                </>
              ) : (
                "Sign In"
              )}
            </Button>

            <p className="text-xs text-center text-muted-foreground">
              Powered by Internet Identity for secure authentication
            </p>
          </CardContent>
        </Card>

        <footer className="text-center text-xs text-muted-foreground">
          © 2025. Built with ❤️ using{" "}
          <a
            href="https://caffeine.ai"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            caffeine.ai
          </a>
        </footer>
      </div>
    </div>
  );
}
