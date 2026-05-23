import type { Principal } from "@icp-sdk/core/principal";
export interface Some<T> {
    __kind__: "Some";
    value: T;
}
export interface None {
    __kind__: "None";
}
export type Option<T> = Some<T> | None;
export interface Folder {
    files: Array<string>;
    subfolders: Array<string>;
    name: string;
    path: string;
}
export interface FileReference {
    hash: string;
    path: string;
}
export interface UploadProgress {
    startTime: bigint;
    uploadedSize: bigint;
    progressPercentage: bigint;
    fileName: string;
    totalSize: bigint;
    lastUpdateTime: bigint;
}
export interface UserProfile {
    name: string;
}
export enum UserRole {
    admin = "admin",
    user = "user",
    guest = "guest"
}
export interface backendInterface {
    assignCallerUserRole(user: Principal, role: UserRole): Promise<void>;
    completeUpload(fileName: string): Promise<void>;
    /**
     * / Create a folder and register it under its parent's subfolders list.
     */
    createFolder(name: string, path: string): Promise<void>;
    /**
     * / Delete a file by its full path.
     */
    deleteFile(filePath: string): Promise<void>;
    /**
     * / Delete a folder and remove it from its parent's subfolders list.
     */
    deleteFolder(path: string): Promise<void>;
    dropFileReference(path: string): Promise<void>;
    getCallerUserProfile(): Promise<UserProfile | null>;
    getCallerUserRole(): Promise<UserRole>;
    getFileReference(path: string): Promise<FileReference>;
    getUploadProgress(fileName: string): Promise<UploadProgress | null>;
    getUserProfile(user: Principal): Promise<UserProfile | null>;
    initializeAccessControl(): Promise<void>;
    isCallerAdmin(): Promise<boolean>;
    listAllFolders(): Promise<Array<Folder>>;
    listFileReferences(): Promise<Array<FileReference>>;
    listFolderContents(path: string): Promise<Folder | null>;
    listRootFolders(): Promise<Array<Folder>>;
    /**
     * / Move a file from source folder to destination folder.
     */
    moveFile(filePath: string, sourceFolderPath: string, destinationFolderPath: string): Promise<void>;
    registerFileReference(path: string, hash: string): Promise<void>;
    saveCallerUserProfile(profile: UserProfile): Promise<void>;
    startUpload(fileName: string, totalSize: bigint): Promise<void>;
    updateUploadProgress(fileName: string, chunkSize: bigint): Promise<void>;
    /**
     * / Upload a file: append to existing folder record, never overwrite.
     */
    uploadFile(name: string, size: bigint, folderPath: string, fileType: string): Promise<void>;
}
