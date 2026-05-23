import Map "mo:core/Map";

module {
    public type FileReference = {
        path : Text;
        hash : Text;
    };

    public type Registry = Map.Map<Text, FileReference>;

    public func new() : Registry {
        Map.empty<Text, FileReference>();
    };

    public func add(registry : Registry, path : Text, hash : Text) {
        registry.add(path, { path; hash });
    };

    public func get(registry : Registry, path : Text) : ?FileReference {
        registry.get(path);
    };

    public func list(registry : Registry) : [FileReference] {
        registry.values().toArray();
    };

    public func remove(registry : Registry, path : Text) {
        registry.remove(path);
    };

    public func toStable(registry : Registry) : [(Text, FileReference)] {
        registry.entries().toArray();
    };

    public func fromStable(entries : [(Text, FileReference)]) : Registry {
        let r = new();
        for ((path, ref) in entries.vals()) {
            r.add(path, ref);
        };
        r;
    };
};


