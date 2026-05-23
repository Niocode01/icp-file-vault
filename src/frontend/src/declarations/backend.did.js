export const idlFactory = ({ IDL }) => {
  const UserRole = IDL.Variant({
    'admin' : IDL.Null,
    'user' : IDL.Null,
    'guest' : IDL.Null,
  });
  const UserProfile = IDL.Record({ 'name' : IDL.Text });
  const FileReference = IDL.Record({ 'hash' : IDL.Text, 'path' : IDL.Text });
  const UploadProgress = IDL.Record({
    'startTime' : IDL.Int,
    'uploadedSize' : IDL.Nat,
    'progressPercentage' : IDL.Nat,
    'fileName' : IDL.Text,
    'totalSize' : IDL.Nat,
    'lastUpdateTime' : IDL.Int,
  });
  const Folder = IDL.Record({
    'files' : IDL.Vec(IDL.Text),
    'subfolders' : IDL.Vec(IDL.Text),
    'name' : IDL.Text,
    'path' : IDL.Text,
  });
  return IDL.Service({
    'assignCallerUserRole' : IDL.Func([IDL.Principal, UserRole], [], []),
    'completeUpload' : IDL.Func([IDL.Text], [], []),
    'createFolder' : IDL.Func([IDL.Text, IDL.Text], [], []),
    'deleteFile' : IDL.Func([IDL.Text], [], []),
    'deleteFolder' : IDL.Func([IDL.Text], [], []),
    'dropFileReference' : IDL.Func([IDL.Text], [], []),
    'getBlob' : IDL.Func([IDL.Text], [IDL.Opt(IDL.Vec(IDL.Nat8))], ['query']),
    'getCallerUserProfile' : IDL.Func([], [IDL.Opt(UserProfile)], ['query']),
    'getCallerUserRole' : IDL.Func([], [UserRole], ['query']),
    'getFileReference' : IDL.Func(
        [IDL.Text],
        [IDL.Opt(FileReference)],
        ['query'],
      ),
    'getUploadProgress' : IDL.Func(
        [IDL.Text],
        [IDL.Opt(UploadProgress)],
        ['query'],
      ),
    'getUserProfile' : IDL.Func(
        [IDL.Principal],
        [IDL.Opt(UserProfile)],
        ['query'],
      ),
    'initializeAccessControl' : IDL.Func([], [], []),
    'isCallerAdmin' : IDL.Func([], [IDL.Bool], ['query']),
    'listAllFolders' : IDL.Func([], [IDL.Vec(Folder)], ['query']),
    'listFileReferences' : IDL.Func([], [IDL.Vec(FileReference)], ['query']),
    'listFolderContents' : IDL.Func([IDL.Text], [IDL.Opt(Folder)], ['query']),
    'listRootFolders' : IDL.Func([], [IDL.Vec(Folder)], ['query']),
    'moveFile' : IDL.Func([IDL.Text, IDL.Text, IDL.Text], [], []),
    'registerFileReference' : IDL.Func([IDL.Text, IDL.Text], [], []),
    'removeBlob' : IDL.Func([IDL.Text], [], []),
    'saveCallerUserProfile' : IDL.Func([UserProfile], [], []),
    'startUpload' : IDL.Func([IDL.Text, IDL.Nat], [], []),
    'storeBlob' : IDL.Func([IDL.Vec(IDL.Nat8)], [IDL.Text], []),
    'updateUploadProgress' : IDL.Func([IDL.Text, IDL.Nat], [], []),
    'uploadFile' : IDL.Func([IDL.Text, IDL.Nat, IDL.Text, IDL.Text], [], []),
  });
};
export const init = ({ IDL }) => { return []; };
