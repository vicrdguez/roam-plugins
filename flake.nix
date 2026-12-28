{
  description = "Pi Roam plugins: development tools and checks";

  inputs.nixpkgs.url = "https://flakehub.com/f/NixOS/nixpkgs/0";

  outputs =
    { nixpkgs, ... }:
    let
      inherit (nixpkgs) lib;
      # Every folder in plugins/ is a plugin, so a new one gets its checks without an edit here.
      plugins = lib.attrNames (
        lib.filterAttrs (_: type: type == "directory") (builtins.readDir ./plugins)
      );
      eachSystem = lib.genAttrs [
        "aarch64-darwin"
        "x86_64-linux"
        "aarch64-linux"
      ];
      perSystem = eachSystem (
        system:
        import ./nix/dev.nix {
          pkgs = nixpkgs.legacyPackages.${system};
          inherit plugins;
          root = ./.;
        }
      );
    in
    {
      apps = lib.mapAttrs (
        _: dev:
        lib.mapAttrs (_: command: {
          type = "app";
          program = lib.getExe command;
        }) dev.commands
      ) perSystem;
      devShells = lib.mapAttrs (_: dev: { default = dev.shell; }) perSystem;
      checks = lib.mapAttrs (_: dev: dev.checks) perSystem;
      formatter = lib.mapAttrs (_: dev: dev.nixfmt) perSystem;
    };
}
