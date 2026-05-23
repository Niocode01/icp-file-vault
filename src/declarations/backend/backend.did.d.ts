import type { Principal } from '@icp-sdk/core/principal';
import type { ActorMethod } from '@icp-sdk/core/agent';
import type { IDL } from '@icp-sdk/core/candid';

export interface FileReference { 'hash' : string, 'path' : string }
export interface Folder {
  'files' : Array<string>,
  'subfolders' : Array<string>,
  'name' : string,
  'path' : string,
}
export interface UploadProgress {
  'startTime' : bigint,
  'uploadedSize' : bigint,
  'progressPercentage' : bigint,
  'fileName' : string,
  'totalSize' : bigint,
  'lastUpdateTime' : bigint,
}
export interface UserProfile { 'name' : string }
export type UserRole = { 'admin' : null } |
  { 'user' : null } |
  { 'guest' : null };
export interface _SERVICE {
  'assignCallerUserRole' : ActorMethod<[Principal, UserRole], undefined>,
  'completeUpload' : ActorMethod<[string], undefined>,
  'createFolder' : ActorMethod<[string, string], undefined>,
  'deleteFile' : ActorMethod<[string], undefined>,
  'deleteFolder' : ActorMethod<[string], undefined>,
  /**
   * / Drop a file reference (caller's registry only).
   */
  'dropFileReference' : ActorMethod<[string], undefined>,
  /**
   * / Retrieve a blob by its SHA-256 hex hash.
   * / Only the original uploaders (owners) can retrieve.
   */
  'getBlob' : ActorMethod<[string], [] | [Uint8Array | number[]]>,
  'getCallerUserProfile' : ActorMethod<[], [] | [UserProfile]>,
  'getCallerUserRole' : ActorMethod<[], UserRole>,
  /**
   * / Get a file reference by path (caller's registry only).
   */
  'getFileReference' : ActorMethod<[string], [] | [FileReference]>,
  'getUploadProgress' : ActorMethod<[string], [] | [UploadProgress]>,
  'getUserProfile' : ActorMethod<[Principal], [] | [UserProfile]>,
  'initializeAccessControl' : ActorMethod<[], undefined>,
  'isCallerAdmin' : ActorMethod<[], boolean>,
  'listAllFolders' : ActorMethod<[], Array<Folder>>,
  /**
   * / List only the CALLER's file references (not all users).
   */
  'listFileReferences' : ActorMethod<[], Array<FileReference>>,
  'listFolderContents' : ActorMethod<[string], [] | [Folder]>,
  'listRootFolders' : ActorMethod<[], Array<Folder>>,
  'moveFile' : ActorMethod<[string, string, string], undefined>,
  /**
   * / Register a file path → hash mapping for the caller.
   */
  'registerFileReference' : ActorMethod<[string, string], undefined>,
  /**
   * / Remove a blob by its SHA-256 hex hash.
   * / Only owners can remove. If any owner removes, the blob is deleted.
   */
  'removeBlob' : ActorMethod<[string], undefined>,
  'saveCallerUserProfile' : ActorMethod<[UserProfile], undefined>,
  'startUpload' : ActorMethod<[string, bigint], undefined>,
  /**
   * / Store a blob. Returns its SHA-256 hex hash.
   * / If content already exists, adds caller to owners list and increments refCount.
   * / Rejects blobs larger than MAX_BLOB_SIZE (100 MB).
   */
  'storeBlob' : ActorMethod<[Uint8Array | number[]], string>,
  'updateUploadProgress' : ActorMethod<[string, bigint], undefined>,
  'uploadFile' : ActorMethod<[string, bigint, string, string], undefined>,
}
export declare const idlFactory: IDL.InterfaceFactory;
export declare const init: (args: { IDL: typeof IDL }) => IDL.Type[];
