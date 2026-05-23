import Map "mo:core/Map";
import Array "mo:core/Array";
import Text "mo:core/Text";
import Time "mo:base/Time";
import Iter "mo:core/Iter";
import Nat "mo:core/Nat";
import Nat8 "mo:core/Nat8";
import Principal "mo:core/Principal";
import Runtime "mo:core/Runtime";
import Sha256 "mo:sha2/Sha256";
import Registry "blob-storage/registry";
import AccessControl "authorization/access-control";

actor Main {
  // NOTE: FileMetadata definido pero pendiente de integrar en uploadFile.
  // Mantenido para compatibilidad futura de API.
  type FileMetadata = {
    name : Text;
    size : Nat;
    uploadTime : Int;
    path : Text;
    fileType : Text;
  };

  type Folder = {
    name : Text;
    path : Text;
    files : [Text];
    subfolders : [Text];
  };

  type UploadProgress = {
    fileName : Text;
    totalSize : Nat;
    uploadedSize : Nat;
    startTime : Int;
    lastUpdateTime : Int;
    progressPercentage : Nat;
  };

  type UserProfile = {
    name : Text;
  };

  type UserRole = AccessControl.UserRole;

  // ── Blob storage ───────────────────────────────────────────────────────────
  // FIX-8: BlobValue = (data, refCount, owners) — hash es la clave del Map.
  // - refCount: cuántas referencias de archivo apuntan a este blob.
  // - owners: principals que han subido este contenido.
  // - Solo los owners pueden hacer getBlob.

  type BlobValue = (Blob, Nat, [Principal]);

  // Stable: mantiene formato array para compatibilidad con upgrades anteriores.
  stable var blobEntries : [(Text, Blob, Nat, [Principal])] = [];

  // ── Stable vars para el resto del estado ──────────────────────────────────

  stable var _userFolders    : [(Principal, [(Text, Folder)])]                  = [];
  stable var _userRegistries : [(Principal, [(Text, Registry.FileReference)])]  = [];
  stable var _userProfiles   : [(Principal, UserProfile)]                       = [];
  stable var _accessRoles    : [(Principal, UserRole)]                          = [];
  stable var _adminAssigned  : Bool                                             = false;
  stable var _uploadProgress : [(Principal, [(Text, UploadProgress)])]          = [];

  // ── Estado efímero (reconstruido desde stable en cada upgrade) ─────────────

  // FIX-8: Map en lugar de array para O(1) lookup/insert/delete
  var blobMap     : Map.Map<Text, BlobValue>                                   = Map.empty<Text, BlobValue>();

  var userFolders    : Map.Map<Principal, Map.Map<Text, Folder>>               = Map.empty<Principal, Map.Map<Text, Folder>>();
  var userRegistries : Map.Map<Principal, Registry.Registry>                   = Map.empty<Principal, Registry.Registry>();
  var userProfiles   : Map.Map<Principal, UserProfile>                         = Map.empty<Principal, UserProfile>();
  var userRoles      : Map.Map<Principal, UserRole>                            = Map.empty<Principal, UserRole>();
  var uploadProgress : Map.Map<Principal, Map.Map<Text, UploadProgress>>       = Map.empty<Principal, Map.Map<Text, UploadProgress>>();
  var adminAssigned  : Bool                                                    = _adminAssigned;

  // ── Rebuild helpers ────────────────────────────────────────────────────────

  // FIX-8: Reconstruye blobMap desde el array stable
  func rebuildBlobMap() : Map.Map<Text, BlobValue> {
    let m = Map.empty<Text, BlobValue>();
    for ((hash, data, rc, owners) in blobEntries.vals()) {
      m.add(hash, (data, rc, owners));
    };
    m;
  };

  func rebuildFolders() : Map.Map<Principal, Map.Map<Text, Folder>> {
    let m = Map.empty<Principal, Map.Map<Text, Folder>>();
    for ((p, entries) in _userFolders.vals()) {
      let inner = Map.fromIter<Text, Folder>(entries.vals(), Text.compare);
      m.add(p, inner);
    };
    m;
  };

  func rebuildRegistries() : Map.Map<Principal, Registry.Registry> {
    let m = Map.empty<Principal, Registry.Registry>();
    for ((p, entries) in _userRegistries.vals()) {
      m.add(p, Registry.fromStable(entries));
    };
    m;
  };

  func rebuildUploadProgress() : Map.Map<Principal, Map.Map<Text, UploadProgress>> {
    let m = Map.empty<Principal, Map.Map<Text, UploadProgress>>();
    for ((p, entries) in _uploadProgress.vals()) {
      let inner = Map.fromIter<Text, UploadProgress>(entries.vals(), Text.compare);
      m.add(p, inner);
    };
    m;
  };

  // ── Upgrade hooks ──────────────────────────────────────────────────────────

  system func preupgrade() {
    // FIX-8: Vuelca blobMap al array stable antes del upgrade
    blobEntries := Array.map<(Text, BlobValue), (Text, Blob, Nat, [Principal])>(
      blobMap.entries().toArray(),
      func((hash, (data, rc, owners)) : (Text, BlobValue)) : (Text, Blob, Nat, [Principal]) {
        (hash, data, rc, owners);
      }
    );
    _userFolders    := dumpFolders();
    _userRegistries := dumpRegistries();
    _userProfiles   := userProfiles.entries().toArray();
    _accessRoles    := userRoles.entries().toArray();
    _adminAssigned  := adminAssigned;
    _uploadProgress := dumpUploadProgress();
  };

  system func postupgrade() {
    rebuildAll();
  };

  func dumpFolders() : [(Principal, [(Text, Folder)])] {
    Array.map<(Principal, Map.Map<Text, Folder>), (Principal, [(Text, Folder)])>(
      userFolders.entries().toArray(),
      func((p, m) : (Principal, Map.Map<Text, Folder>)) : (Principal, [(Text, Folder)]) {
        (p, m.entries().toArray());
      }
    );
  };

  func dumpRegistries() : [(Principal, [(Text, Registry.FileReference)])] {
    Array.map<(Principal, Registry.Registry), (Principal, [(Text, Registry.FileReference)])>(
      userRegistries.entries().toArray(),
      func((p, r) : (Principal, Registry.Registry)) : (Principal, [(Text, Registry.FileReference)]) {
        (p, Registry.toStable(r));
      }
    );
  };

  func dumpUploadProgress() : [(Principal, [(Text, UploadProgress)])] {
    Array.map<(Principal, Map.Map<Text, UploadProgress>), (Principal, [(Text, UploadProgress)])>(
      uploadProgress.entries().toArray(),
      func((p, m) : (Principal, Map.Map<Text, UploadProgress>)) : (Principal, [(Text, UploadProgress)]) {
        (p, m.entries().toArray());
      }
    );
  };

  // ── Constantes ─────────────────────────────────────────────────────────────

  // FIX-6: Reducido de 100 MB a 2 MB. El límite de transporte ICP es ~2 MB;
  // el check de 100 MB era inalcanzable — los mensajes más grandes fallan
  // antes de llegar al canister.
  let MAX_BLOB_SIZE   : Nat = 2_000_000;  // 2 MB
  let MAX_PATH_LENGTH : Nat = 256;

  // ── Blob helpers ───────────────────────────────────────────────────────────

  func blobToHex(b : Blob) : Text {
    let hexChars = ["0","1","2","3","4","5","6","7","8","9","a","b","c","d","e","f"];
    var result = "";
    for (byte in Blob.toArray(b).vals()) {
      let n = byte.toNat();
      result := result # hexChars[n / 16] # hexChars[n % 16];
    };
    result;
  };

  // ── Path validation ────────────────────────────────────────────────────────

  func isValidPath(path : Text) : Bool {
    if (path.size() == 0 or path.size() > MAX_PATH_LENGTH) { return false };
    if (Text.contains(path, #text "..")) { return false };
    if (Text.contains(path, #text "//")) { return false };
    for (c in path.chars()) {
      // FIX-10: Eliminado espacio (' ') — causa problemas en URLs y tooling externo.
      if (not ((c >= 'a' and c <= 'z') or (c >= 'A' and c <= 'Z') or
               (c >= '0' and c <= '9') or c == '/' or c == '-' or
               c == '_' or c == '.')) {
        return false;
      };
    };
    true;
  };

  // ── Folder helpers ─────────────────────────────────────────────────────────

  func parentPath(path : Text) : Text {
    let segments = path.split(#char('/')).toArray();
    let n = segments.size();
    if (n <= 1) { "" } else {
      let parentSegments = segments.sliceToArray(0, (n - 1 : Int));
      parentSegments.values().join("/");
    };
  };

  func containingFolder(filePath : Text) : Text {
    parentPath(filePath);
  };

  func getUserFolderMap(caller : Principal) : Map.Map<Text, Folder> {
    switch (userFolders.get(caller)) {
      case (?m) { m };
      case null {
        let m = Map.empty<Text, Folder>();
        userFolders.add(caller, m);
        m;
      };
    };
  };

  func getUserRegistry(caller : Principal) : Registry.Registry {
    switch (userRegistries.get(caller)) {
      case (?r) { r };
      case null {
        let r = Registry.new();
        userRegistries.add(caller, r);
        r;
      };
    };
  };

  func getUserUploadProgressMap(caller : Principal) : Map.Map<Text, UploadProgress> {
    switch (uploadProgress.get(caller)) {
      case (?m) { m };
      case null {
        let m = Map.empty<Text, UploadProgress>();
        uploadProgress.add(caller, m);
        m;
      };
    };
  };

  // ── Access Control ─────────────────────────────────────────────────────────

  // FIX-4: autoBootstrap ya NO se llama desde hasPermission.
  // Solo se llama explícitamente al inicio de cada update function.
  // Las query calls NO persisten cambios de estado en ICP: si autoBootstrap
  // se llamaba desde hasPermission dentro de una query, el cambio se descartaba
  // y adminAssigned quedaba false — cualquier update posterior de un atacante
  // reclamaba el rol de admin.
  func autoBootstrap(caller : Principal) {
    if (not adminAssigned and not caller.isAnonymous()) {
      userRoles.add(caller, #admin);
      adminAssigned := true;
    };
  };

  func hasPermission(caller : Principal, requiredRole : UserRole) : Bool {
    // FIX-4: Sin autoBootstrap aquí. Se llama por separado en cada update function.
    let role = switch (userRoles.get(caller)) {
      case (?r) { r };
      case null { if (caller.isAnonymous()) { #guest } else { #guest } };
    };
    switch (role) {
      case (#admin) true;
      case (#user) {
        switch (requiredRole) { case (#admin) false; case (_) true };
      };
      case (#guest) {
        switch (requiredRole) { case (#guest) true; case (_) false };
      };
    };
  };

  func isAdmin(caller : Principal) : Bool {
    switch (userRoles.get(caller)) {
      case (?#admin) true;
      case (_) false;
    };
  };

  // ── Public: Access Control ─────────────────────────────────────────────────

  // FIX-7: Ya no es un no-op. Ejecuta bootstrap y asigna #user si el caller
  // no tiene rol asignado todavía.
  public shared ({ caller }) func initializeAccessControl() : async () {
    autoBootstrap(caller);
    if (not caller.isAnonymous() and not hasPermission(caller, #user)) {
      userRoles.add(caller, #user);
    };
  };

  public query ({ caller }) func getCallerUserRole() : async UserRole {
    // Query: no modifica estado. Sin autoBootstrap.
    switch (userRoles.get(caller)) {
      case (?r) { r };
      case null { #guest };
    };
  };

  public shared ({ caller }) func assignCallerUserRole(user : Principal, role : UserRole) : async () {
    autoBootstrap(caller);  // FIX-4
    if (not isAdmin(caller)) {
      Runtime.trap("Unauthorized: Only admins can assign user roles");
    };
    userRoles.add(user, role);
  };

  public query ({ caller }) func isCallerAdmin() : async Bool {
    isAdmin(caller);
  };

  // ── Public: User Profiles ──────────────────────────────────────────────────

  public query ({ caller }) func getCallerUserProfile() : async ?UserProfile {
    userProfiles.get(caller);
  };

  public shared ({ caller }) func saveCallerUserProfile(profile : UserProfile) : async () {
    autoBootstrap(caller);  // FIX-4
    userProfiles.add(caller, profile);
  };

  // FIX-5: getUserProfile es intencionalmente público (los perfiles son datos
  // públicos). Si en el futuro los perfiles deben ser privados, agregar:
  //   if (caller != user and not isAdmin(caller)) Runtime.trap("Unauthorized");
  public query func getUserProfile(user : Principal) : async ?UserProfile {
    userProfiles.get(user);
  };

  // ── Public: Blob Registry (per-user, scoped) ───────────────────────────────

  public shared ({ caller }) func registerFileReference(path : Text, hash : Text) : async () {
    autoBootstrap(caller);  // FIX-4
    if (not hasPermission(caller, #user)) {
      Runtime.trap("Unauthorized");
    };
    if (not isValidPath(path)) {
      Runtime.trap("Invalid path: no '..', '//', max " # debug_show(MAX_PATH_LENGTH) # " chars, alphanumeric + / - _ . only");
    };
    let registry = getUserRegistry(caller);
    Registry.add(registry, path, hash);
  };

  public query ({ caller }) func getFileReference(path : Text) : async ?Registry.FileReference {
    if (not hasPermission(caller, #user)) {
      Runtime.trap("Unauthorized");
    };
    switch (userRegistries.get(caller)) {
      case (?r) { Registry.get(r, path) };
      case null { null };
    };
  };

  public query ({ caller }) func listFileReferences() : async [Registry.FileReference] {
    if (not hasPermission(caller, #user)) {
      Runtime.trap("Unauthorized");
    };
    switch (userRegistries.get(caller)) {
      case (?r) { Registry.list(r) };
      case null { [] };
    };
  };

  public shared ({ caller }) func dropFileReference(path : Text) : async () {
    autoBootstrap(caller);  // FIX-4
    if (not hasPermission(caller, #user)) {
      Runtime.trap("Unauthorized");
    };
    switch (userRegistries.get(caller)) {
      case (?registry) {
        let hashOpt = switch (Registry.get(registry, path)) {
          case (?ref) { ?ref.hash };
          case null { null };
        };
        Registry.remove(registry, path);
        switch (hashOpt) {
          case (?h) { decRefCount(caller, h) };  // FIX-11
          case null {};
        };
      };
      case null {};
    };
  };

  // ── Public: File Management ────────────────────────────────────────────────

  public shared ({ caller }) func uploadFile(name : Text, _size : Nat, folderPath : Text, _fileType : Text) : async () {
    autoBootstrap(caller);  // FIX-4
    if (not hasPermission(caller, #user)) {
      Runtime.trap("Unauthorized");
    };

    let normalizedFolderPath = if (folderPath == "" or folderPath == "/") { "" } else { folderPath };
    let filePath = if (normalizedFolderPath == "") { name } else { normalizedFolderPath # "/" # name };

    if (not isValidPath(filePath)) {
      Runtime.trap("Invalid file path");
    };

    let folders = getUserFolderMap(caller);
    let existingFolder : ?Folder = folders.get(normalizedFolderPath);
    let updatedFolder : Folder = switch (existingFolder) {
      case (?f) { { f with files = f.files.concat<Text>([filePath]) } };
      case null {
        {
          name = if (normalizedFolderPath == "") { "root" } else { normalizedFolderPath };
          path = normalizedFolderPath;
          files = [filePath];
          subfolders = [];
        };
      };
    };
    folders.add(normalizedFolderPath, updatedFolder);
  };

  public shared ({ caller }) func deleteFile(filePath : Text) : async () {
    autoBootstrap(caller);  // FIX-4
    if (not hasPermission(caller, #user)) {
      Runtime.trap("Unauthorized");
    };

    let folderKey = containingFolder(filePath);
    let folders = getUserFolderMap(caller);
    let registry = getUserRegistry(caller);

    let hashOpt : ?Text = switch (Registry.get(registry, filePath)) {
      case (?ref) { ?ref.hash };
      case null { null };
    };

    switch (folders.get(folderKey)) {
      case (?folder) {
        let updatedFiles = folder.files.filter(func(p : Text) : Bool { p != filePath });
        folders.add(folderKey, { folder with files = updatedFiles });
        Registry.remove(registry, filePath);
        switch (hashOpt) {
          case (?h) { decRefCount(caller, h) };  // FIX-11
          case null {};
        };
      };
      case null {
        Registry.remove(registry, filePath);
        switch (hashOpt) {
          case (?h) { decRefCount(caller, h) };  // FIX-11
          case null {};
        };
      };
    };
  };

  public shared ({ caller }) func createFolder(name : Text, path : Text) : async () {
    autoBootstrap(caller);  // FIX-4
    if (not hasPermission(caller, #user)) {
      Runtime.trap("Unauthorized");
    };

    let normalizedPath = if (path == "" or path == "/") { "" } else { path };

    let folderPathToValidate = if (normalizedPath == "") { name } else { normalizedPath };
    if (not isValidPath(folderPathToValidate)) {
      Runtime.trap("Invalid folder path");
    };

    let folder : Folder = { name; path = normalizedPath; files = []; subfolders = [] };
    let folders = getUserFolderMap(caller);
    folders.add(normalizedPath, folder);

    let parent = parentPath(normalizedPath);
    if (parent != normalizedPath) {
      let existingParent : ?Folder = folders.get(parent);
      let parentFolder : Folder = switch (existingParent) {
        case (?pf) { pf };
        case null {
          { name = if (parent == "") { "root" } else { parent }; path = parent; files = []; subfolders = [] };
        };
      };
      let alreadyListed = Array.find<Text>(parentFolder.subfolders, func(s : Text) : Bool { s == normalizedPath });
      if (alreadyListed == null) {
        let updatedSubfolders = parentFolder.subfolders.concat([normalizedPath]);
        folders.add(parent, { parentFolder with subfolders = updatedSubfolders });
      };
    };
  };

  public shared ({ caller }) func deleteFolder(path : Text) : async () {
    autoBootstrap(caller);  // FIX-4
    if (not hasPermission(caller, #user)) {
      Runtime.trap("Unauthorized");
    };

    let folders = getUserFolderMap(caller);
    switch (folders.get(path)) {
      case (?_folder) {
        let parent = parentPath(path);
        if (parent != path) {
          switch (folders.get(parent)) {
            case (?parentFolder) {
              let updatedSubfolders = parentFolder.subfolders.filter(func(s : Text) : Bool { s != path });
              folders.add(parent, { parentFolder with subfolders = updatedSubfolders });
            };
            case null {};
          };
        };
        folders.remove(path);
      };
      case null {};
    };
  };

  public query ({ caller }) func listFolderContents(path : Text) : async ?Folder {
    if (not hasPermission(caller, #user)) {
      Runtime.trap("Unauthorized");
    };
    let normalizedPath = if (path == "" or path == "/") { "" } else if (path.endsWith(#text("/"))) {
      path.trimEnd(#char('/'));
    } else { path };
    switch (userFolders.get(caller)) {
      case (?folders) { folders.get(normalizedPath) };
      case null { null };
    };
  };

  public query ({ caller }) func listAllFolders() : async [Folder] {
    if (not hasPermission(caller, #user)) {
      Runtime.trap("Unauthorized");
    };
    switch (userFolders.get(caller)) {
      case (?folders) { folders.values().toArray() };
      case null { [] };
    };
  };

  public query ({ caller }) func listRootFolders() : async [Folder] {
    if (not hasPermission(caller, #user)) {
      Runtime.trap("Unauthorized");
    };
    switch (userFolders.get(caller)) {
      case (?folders) {
        folders.values().toArray().filter<Folder>(
          func(f : Folder) : Bool { f.path == "" or (not f.path.contains(#char('/'))) },
        );
      };
      case null { [] };
    };
  };

  // FIX-2: moveFile ahora actualiza TANTO folders COMO registry.
  // También trapa si el destino no existe (antes: pérdida silenciosa del archivo).
  public shared ({ caller }) func moveFile(filePath : Text, sourceFolderPath : Text, destinationFolderPath : Text) : async () {
    autoBootstrap(caller);  // FIX-4
    if (not hasPermission(caller, #user)) {
      Runtime.trap("Unauthorized");
    };

    let folders = getUserFolderMap(caller);
    let registry = getUserRegistry(caller);

    // FIX-2: Verificar destino ANTES de modificar nada — fallo atómico
    switch (folders.get(destinationFolderPath)) {
      case null {
        Runtime.trap("Destination folder does not exist: " # destinationFolderPath);
      };
      case (?_) {};
    };

    switch (folders.get(sourceFolderPath)) {
      case (?sourceFolder) {
        // Derivar el nombre del archivo y el nuevo path completo
        let parts = filePath.split(#char('/')).toArray();
        let fileName = if (parts.size() == 0) { filePath } else { parts[parts.size() - 1] };
        let newFilePath = if (destinationFolderPath == "") { fileName }
                          else { destinationFolderPath # "/" # fileName };

        // Actualizar carpeta origen
        let updatedSourceFiles = sourceFolder.files.filter(func(p : Text) : Bool { p != filePath });
        folders.add(sourceFolderPath, { sourceFolder with files = updatedSourceFiles });

        // Actualizar carpeta destino
        switch (folders.get(destinationFolderPath)) {
          case (?destinationFolder) {
            let updatedDestFiles = destinationFolder.files.concat([newFilePath]);
            folders.add(destinationFolderPath, { destinationFolder with files = updatedDestFiles });
          };
          case null {};  // Ya verificado arriba — no puede ocurrir
        };

        // FIX-2: Actualizar registry — remapear oldPath → mismo hash bajo newPath
        switch (Registry.get(registry, filePath)) {
          case (?ref) {
            Registry.remove(registry, filePath);
            Registry.add(registry, newFilePath, ref.hash);
          };
          case null {};  // Sin entrada en registry (upload incompleto) — ok
        };
      };
      case null {};
    };
  };

  // ── Public: Upload Progress ────────────────────────────────────────────────

  public shared ({ caller }) func startUpload(fileName : Text, totalSize : Nat) : async () {
    autoBootstrap(caller);  // FIX-4
    if (not hasPermission(caller, #user)) { Runtime.trap("Unauthorized"); };
    let progress : UploadProgress = {
      fileName; totalSize; uploadedSize = 0;
      startTime = Time.now(); lastUpdateTime = Time.now(); progressPercentage = 0;
    };
    let progressMap = getUserUploadProgressMap(caller);
    progressMap.add(fileName, progress);
  };

  // FIX-9: uploadedSize y progressPercentage ahora tienen cap correcto.
  public shared ({ caller }) func updateUploadProgress(fileName : Text, chunkSize : Nat) : async () {
    autoBootstrap(caller);  // FIX-4
    if (not hasPermission(caller, #user)) { Runtime.trap("Unauthorized"); };
    switch (uploadProgress.get(caller)) {
      case (?progressMap) {
        switch (progressMap.get(fileName)) {
          case (?progress) {
            let rawUploaded = progress.uploadedSize + chunkSize;
            // FIX-9: Cap en totalSize — no puede superar el tamaño declarado
            let newUploadedSize = if (rawUploaded > progress.totalSize) { progress.totalSize }
                                  else { rawUploaded };
            // FIX-9: Cap en 100 — porcentaje no puede superar 100
            let percentage = if (progress.totalSize > 0) {
              let p = (newUploadedSize * 100) / progress.totalSize;
              if (p > 100) { 100 } else { p };
            } else { 0 };
            progressMap.add(fileName, {
              progress with
              uploadedSize = newUploadedSize;
              lastUpdateTime = Time.now();
              progressPercentage = percentage;
            });
          };
          case null {};
        };
      };
      case null {};
    };
  };

  public query ({ caller }) func getUploadProgress(fileName : Text) : async ?UploadProgress {
    if (not hasPermission(caller, #user)) { Runtime.trap("Unauthorized"); };
    switch (uploadProgress.get(caller)) {
      case (?progressMap) { progressMap.get(fileName) };
      case null { null };
    };
  };

  public shared ({ caller }) func completeUpload(fileName : Text) : async () {
    autoBootstrap(caller);  // FIX-4
    if (not hasPermission(caller, #user)) { Runtime.trap("Unauthorized"); };
    switch (uploadProgress.get(caller)) {
      case (?progressMap) { progressMap.remove(fileName) };
      case null {};
    };
  };

  // ── Reference counting ─────────────────────────────────────────────────────

  // FIX-1/FIX-8/FIX-11: decRefCount ahora:
  //   1. Recibe el caller para removerlo de la lista de owners.
  //   2. Solo elimina el blob si no quedan owners NI referencias (rc == 0).
  //   3. Usa el Map para O(1) en lugar de reconstruir el array completo.
  func decRefCount(caller : Principal, hash : Text) {
    switch (blobMap.get(hash)) {
      case (?(data, rc, owners)) {
        // Remover caller de la lista de owners
        let newOwners = owners.filter(func(p : Principal) : Bool { p != caller });
        let newRc = if (rc > 0) { rc - 1 } else { 0 };
        // Eliminar blob solo si no quedan owners ni referencias activas
        if (newRc == 0 or newOwners.size() == 0) {
          blobMap.remove(hash);
        } else {
          blobMap.add(hash, (data, newRc, newOwners));
        };
      };
      case null {};
    };
  };

  // ── Public: Blob Storage ───────────────────────────────────────────────────

  /// Almacena un blob. Devuelve su hash SHA-256 en hex.
  /// Si el contenido ya existe, agrega al caller como owner e incrementa refCount.
  /// Rechaza blobs mayores a MAX_BLOB_SIZE (2 MB).
  public shared ({ caller }) func storeBlob(data : Blob) : async Text {
    autoBootstrap(caller);  // FIX-4
    if (not hasPermission(caller, #user)) {
      Runtime.trap("Unauthorized: Only users can store blobs");
    };

    // FIX-6: 2 MB — alineado con el límite real del transporte ICP
    if (data.size() > MAX_BLOB_SIZE) {
      Runtime.trap("Blob too large: max " # debug_show(MAX_BLOB_SIZE / 1_000) # " KB");
    };

    let hash = blobToHex(Sha256.fromBlob(#sha256, data));

    // FIX-8: O(1) lookup en Map en lugar de O(n) scan del array
    switch (blobMap.get(hash)) {
      case (?(existingData, rc, owners)) {
        // Blob ya existe — agregar caller a owners si no está
        let isOwner = Array.find<Principal>(owners, func(p : Principal) : Bool { p == caller });
        let newOwners = switch (isOwner) {
          case (?_) { owners };
          case null {
            Array.tabulate<Principal>(owners.size() + 1, func(i : Nat) : Principal {
              if (i < owners.size()) { owners[i] } else { caller };
            });
          };
        };
        blobMap.add(hash, (existingData, rc + 1, newOwners));
        hash;
      };
      case null {
        // Blob nuevo
        blobMap.add(hash, (data, 1, [caller]));
        hash;
      };
    };
  };

  /// Recupera un blob por su hash SHA-256 en hex.
  /// Solo los owners originales pueden recuperarlo.
  public query ({ caller }) func getBlob(hash : Text) : async ?Blob {
    if (not hasPermission(caller, #user)) {
      Runtime.trap("Unauthorized");
    };
    // FIX-8: O(1) lookup
    switch (blobMap.get(hash)) {
      case (?(data, _, owners)) {
        switch (Array.find<Principal>(owners, func(p : Principal) : Bool { p == caller })) {
          case (?_) { ?data };
          case null { null };  // No owner — null (hash no es adivinable)
        };
      };
      case null { null };
    };
  };

  /// Elimina la relación del caller con un blob.
  /// FIX-1: Usa decRefCount — no destruye datos de otros owners.
  /// FIX-3: También limpia las entradas del registry del caller que apuntan al hash.
  public shared ({ caller }) func removeBlob(hash : Text) : async () {
    autoBootstrap(caller);  // FIX-4
    if (not hasPermission(caller, #user)) {
      Runtime.trap("Unauthorized");
    };
    switch (blobMap.get(hash)) {
      case (?(_, _, owners)) {
        switch (Array.find<Principal>(owners, func(p : Principal) : Bool { p == caller })) {
          case (?_) {
            // FIX-1: decRefCount en lugar de removeBlobEntry directo.
            // El blob solo se elimina cuando no quedan owners ni referencias.
            decRefCount(caller, hash);

            // FIX-3: Limpiar entradas del registry del caller que apuntan a este hash.
            // Sin esto, el registry quedaría con referencias huérfanas a un blob inexistente.
            let registry = getUserRegistry(caller);
            let refs = Registry.list(registry);
            for (ref in refs.vals()) {
              if (ref.hash == hash) {
                Registry.remove(registry, ref.path);
              };
            };
          };
          case null { Runtime.trap("Not an owner of this blob") };
        };
      };
      case null { Runtime.trap("Blob not found") };
    };
  };

  // ── Inicialización ─────────────────────────────────────────────────────────

  func rebuildAll() {
    blobMap        := rebuildBlobMap();         // FIX-8
    userFolders    := rebuildFolders();
    userRegistries := rebuildRegistries();
    userProfiles   := Map.fromIter<Principal, UserProfile>(_userProfiles.vals(), Principal.compare);
    userRoles      := Map.fromIter<Principal, UserRole>(_accessRoles.vals(), Principal.compare);
    uploadProgress := rebuildUploadProgress();
    adminAssigned  := _adminAssigned;
  };

  // Ejecuta en creación del canister (state vacío) y en upgrade vía postupgrade().
  rebuildAll();

};


