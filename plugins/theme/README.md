# Theme

A look for Roam. For now it sets the typography: Iosevka Aile for controls and prompts, Etoile for replies and documents, and Iosevka for code.

Installing it changes nothing until you turn it on. Open your settings from your name in the title bar, choose **Preferences**, and turn on **Iosevka theme** under Appearance. The choice is yours alone and follows you to every browser. Other people on the same Pi make their own.

The styles rely on Roam's font variables and on the transcript's answer and Markdown data attributes.

## Fonts

The bundled WOFF2 faces are Latin and punctuation subsets of Iosevka. The rest falls through to installed faces and Roam's original fonts. Run `bash fonts.sh` with uv and the corresponding Font Book collections installed to regenerate them.

## License

The code is under the [MIT license](LICENSE). The fonts in `assets/` are not: they are under the [SIL Open Font License](FONT-LICENSE.md), which must stay with them.
