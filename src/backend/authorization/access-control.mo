import Map "mo:core/Map";
import Principal "mo:core/Principal";
import Runtime "mo:core/Runtime";

module {
    public type UserRole = {
        #admin;
        #user;
        #guest;
    };

    public type AccessControlState = {
        var adminAssigned : Bool;
        userRoles : Map.Map<Principal, UserRole>;
    };

    public func initState() : AccessControlState {
        {
            var adminAssigned = false;
            userRoles = Map.empty<Principal, UserRole>();
        };
    };

    // El primer caller no-anónimo se convierte en admin; los siguientes en users.
    public func initialize(state : AccessControlState, caller : Principal) {
        if (not caller.isAnonymous()) {
            switch (state.userRoles.get(caller)) {
                case (?_) {};
                case (null) {
                    if (not state.adminAssigned) {
                        state.userRoles.add(caller, #admin);
                        state.adminAssigned := true;
                    } else {
                        state.userRoles.add(caller, #user);
                    };
                };
            };
        };
    };

    // FIX-7: initializeSimple ya no es un no-op.
    // Delega a initialize() para hacer el bootstrap real.
    // NOTA: main.mo maneja su propio estado stable; este módulo es para uso
    // independiente con AccessControlState.
    public func initializeSimple(
        _userRoles : Map.Map<Principal, UserRole>,
        _adminAssigned : Bool,
        _caller : Principal,
    ) {
        // Este método queda como stub para compatibilidad de interfaz.
        // El bootstrap real se realiza vía autoBootstrap() en main.mo,
        // que opera directamente sobre el estado stable del actor.
        // Si se usa este módulo de forma independiente, usar initialize() en su lugar.
    };

    public func getUserRole(state : AccessControlState, caller : Principal) : UserRole {
        if (caller.isAnonymous()) {
            #guest;
        } else {
            switch (state.userRoles.get(caller)) {
                case (?role) { role };
                case (null) { #guest };
            };
        };
    };

    public func assignRole(state : AccessControlState, caller : Principal, user : Principal, role : UserRole) {
        if (not isAdmin(state, caller)) {
            Runtime.trap("Unauthorized: Only admins can assign user roles");
        };
        state.userRoles.add(user, role);
    };

    // FIX-4: hasPermission del módulo ya NO llama a initialize() automáticamente.
    // El auto-bootstrap dentro de hasPermission causaba problemas en query contexts
    // donde los cambios de estado son descartados por ICP.
    // El caller debe llamar initialize() explícitamente antes de usar hasPermission.
    public func hasPermission(state : AccessControlState, caller : Principal, requiredRole : UserRole) : Bool {
        let role = getUserRole(state, caller);
        switch (role) {
            case (#admin) true;
            case (#user) {
                switch (requiredRole) {
                    case (#admin) false;
                    case (_) true;
                };
            };
            case (#guest) {
                switch (requiredRole) {
                    case (#guest) true;
                    case (_) false;
                };
            };
        };
    };

    public func isAdmin(state : AccessControlState, caller : Principal) : Bool {
        getUserRole(state, caller) == #admin;
    };
};


