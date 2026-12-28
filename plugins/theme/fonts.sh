set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p assets
for face in IosevkaAile IosevkaEtoile SGr-Iosevka; do
  case $face in
    IosevkaAile) family='Iosevka Aile'; italic=2;;
    IosevkaEtoile) family='Iosevka Etoile'; italic=2;;
    SGr-Iosevka) family='Iosevka'; italic=3;;
  esac
  for variant in Regular SemiBold Bold Italic; do
    idx=0; style=normal; weight=400
    case $variant in
      SemiBold) weight=600;; Bold) weight=700;; Italic) style=italic; idx=$italic;;
    esac
    uvx --with brotli --from fonttools pyftsubset "$HOME/Library/Fonts/$face-${variant/Italic/Regular}.ttc" --font-number=$idx --unicodes=U+0020-024F,U+0300-036F,U+1E00-1EFF,U+2000-206F,U+20AC,U+2190-2199,U+2500-257F --flavor=woff2 --output-file="$tmp/f.woff2"
    cp "$tmp/f.woff2" "assets/$face-$variant.woff2"
    echo "@font-face{font-family:'Roam $family';font-weight:$weight;font-style:$style;font-display:swap;src:url(./assets/$face-$variant.woff2) format('woff2')}" >> "$tmp/fonts"
  done
done
cp "$tmp/fonts" faces.css
