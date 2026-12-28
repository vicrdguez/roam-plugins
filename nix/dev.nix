{
  pkgs,
  plugins,
  root,
}:
let
  inherit (pkgs) lib;
  nodejs = pkgs.nodejs_26;

  # package-lock.json decides every npm package. Nix fetches them by its hashes.
  modules = pkgs.importNpmLock.buildNodeModules {
    inherit nodejs;
    npmRoot = lib.fileset.toSource {
      inherit root;
      fileset = lib.fileset.unions [
        (root + "/package.json")
        (root + "/package-lock.json")
      ];
    };
  };
  tools = [
    nodejs
    pkgs.nixfmt
    pkgs.git
    pkgs.coreutils
    pkgs.findutils
  ];
  # A copy, not a link: Pi Roam's plugin builds are many times slower when packages resolve into /nix/store,
  # and Skiff's tests then time out.
  install = ''
    if [ "$(cat node_modules/.from-flake 2>/dev/null)" != "${modules}" ]; then
      if [ -e node_modules ] && [ ! -e node_modules/.from-flake ]; then
        echo "node_modules didn't come from this flake. Remove it and run this again." >&2
        exit 1
      fi
      echo "Installing npm packages from the flake (after a change to package-lock.json)" >&2
      copy="$(mktemp -d node_modules.XXXXXX)"
      cp -R ${modules}/node_modules/. "$copy"
      chmod -R u+w "$copy"
      echo "${modules}" > "$copy/.from-flake"
      rm -rf node_modules
      mv "$copy" node_modules
    fi
  '';

  # The same steps for a checkout and for `nix flake check`, on the plugin in $1.
  checkOne = ''
    check_one() {
      echo "== check $1"
      tsc -p "plugins/$1"
      biome check --error-on-warnings "plugins/$1"
      pi-roam plugin check "plugins/$1"
    }
  '';
  testOne = ''
    test_one() (
      cd "plugins/$1"
      shopt -s nullglob
      flags=(--disable-warning=ExperimentalWarning --test --test-timeout=120000)
      server=(test/*.test.ts)
      page=(test/*.test.tsx)
      echo "== test $1: ''${#server[@]} server and ''${#page[@]} page test files"
      if [ "''${#server[@]}" -gt 0 ]; then
        node "''${flags[@]}" --import @earendil-works/pi-roam/v1/testing/register "''${server[@]}"
      fi
      if [ "''${#page[@]}" -gt 0 ]; then
        node "''${flags[@]}" --import @earendil-works/pi-roam/v1/testing/page --test-force-exit "''${page[@]}"
      fi
    )
  '';

  command =
    name: text:
    pkgs.writeShellApplication {
      inherit name;
      runtimeInputs = tools;
      text = ''
        cd "$(git rev-parse --show-toplevel)"
        ${install}
        export PATH="$PWD/node_modules/.bin:$PATH"
        if [ "$#" -eq 0 ]; then
          set -- ${lib.escapeShellArgs plugins}
        fi
        for plugin in "$@"; do
          if [ ! -f "plugins/$plugin/plugin.json" ]; then
            echo "No plugin named $plugin in plugins/." >&2
            exit 2
          fi
        done
        ${text}
      '';
    };

  isolated =
    plugin:
    pkgs.runCommand "check-${plugin}"
      {
        nativeBuildInputs = tools;
        src = lib.fileset.toSource {
          inherit root;
          fileset = lib.fileset.unions [
            (root + "/package.json")
            (root + "/biome.json")
            (root + "/plugins/${plugin}")
          ];
        };
        __darwinAllowLocalNetworking = true;
      }
      ''
        cp -R "$src" source
        chmod -R u+w source
        cd source
        export HOME="$TMPDIR/home"
        mkdir -p "$HOME"
        ${install}
        export PATH="$PWD/node_modules/.bin:$PATH"
        ${checkOne}
        ${testOne}
        check_one ${plugin}
        test_one ${plugin}
        touch "$out"
      '';
in
{
  inherit (pkgs) nixfmt;
  commands = {
    fmt = command "fmt" ''
      for plugin in "$@"; do biome check --write "plugins/$plugin"; done
      nixfmt flake.nix nix/*.nix
    '';
    check = command "check" ''
      ${checkOne}
      for plugin in "$@"; do check_one "$plugin"; done
    '';
    test = command "test" ''
      ${testOne}
      for plugin in "$@"; do test_one "$plugin"; done
    '';
    # Uses no npm packages, so it still runs when package.json and the lockfile disagree.
    lock = pkgs.writeShellApplication {
      name = "lock";
      runtimeInputs = tools;
      text = ''
        cd "$(git rev-parse --show-toplevel)"
        npm install --package-lock-only --ignore-scripts --no-audit --no-fund
      '';
    };
  };
  # Prefixed, so no plugin's folder name can replace another check.
  checks =
    lib.mapAttrs' (name: lib.nameValuePair "plugin-${name}") (lib.genAttrs plugins isolated)
    // {
      nix = pkgs.runCommand "check-nix" { nativeBuildInputs = [ pkgs.nixfmt ]; } ''
        nixfmt --check ${root + "/flake.nix"} ${root + "/nix"}/*.nix
        touch "$out"
      '';
    };
  shell = pkgs.mkShellNoCC {
    packages = tools;
    shellHook = ''
      repo="$(git rev-parse --show-toplevel)"
      (
        cd "$repo"
        ${install}
      ) || exit 1
      # Last, so `pi-roam` stays the installed Pi's command and not the test kit's.
      export PATH="$PATH:$repo/node_modules/.bin"
    '';
  };
}
