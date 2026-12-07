# Bundled fonts

这些字体随 OpenSpecMarkdownReader 安装包分发，用于在未安装字体的干净、离线 Windows 环境提供默认显示。
**请勿修改、子集化或改名后重新分发 HarmonyOS Sans。**

## Files

| File | Bytes | SHA-256 |
|------|-------|---------|
| `HarmonyOS_Sans_SC_Regular.ttf` | 8,261,128 | `297b088424be212207df2ce8b98e335468b782aa6b96832af0b8b773d711e2b1` |
| `HarmonyOS_Sans_SC_Bold.ttf` | 8,158,996 | `43a424b85e47fb53a17b3b32026a71801f86f8e022ca6798d186b47d39fa5f01` |
| `JetBrainsMono-Regular.woff2` | 92,380 | `f1a7a03672cdd494ce0d5543fac6e4360fe22403c6de297fdc2e55a815f7baff` |
| `JetBrainsMono-Bold.woff2` | 94,628 | `08863c7964612257a90bd821e3127dc5ccb0b5046f881673a1ade5809eb21d0f` |

Internal CSS family names (aliases only; font files are unchanged):

- `OSMR HarmonyOS Sans SC` → HarmonyOS Sans SC Regular/Bold
- `OSMR JetBrains Mono` → JetBrains Mono Regular/Bold

## Sources

- HarmonyOS Sans SC: `https://github.com/ajacocks/harmonyos-sans-font`
  - commit `33172a5f6b9122f2310a6a26c64f7f64e38a8456` (main)
  - original vendor page: `https://developer.harmonyos.com/cn/docs/design/des-guides/font-0000001157868583`
- JetBrains Mono: `https://github.com/JetBrains/JetBrainsMono`
  - commit `19371302b95d218af43299bce79ddbddd0bc364d` (master)
  - webfont files from `fonts/webfonts/`

## Licenses

- `LICENSES/HarmonyOS_Sans_LICENSE.txt` — HarmonyOS Sans Fonts License Agreement
  (Copyright 2021 Huawei Device Co., Ltd.). The license permits use, embedding, bundling and
  redistribution of **unmodified** copies with software, provided the software gives a prominent
  notice that HarmonyOS Sans Fonts are used and retains the copyright notice and agreement.
  It does **not** permit modifying the fonts (including subsetting) or redistributing them as a
  standalone font product.
- `LICENSES/JetBrainsMono_OFL.txt` — SIL Open Font License 1.1. JetBrains Mono may be embedded
  and redistributed with software; the license text is retained.

The settings panel shows the required HarmonyOS Sans notice and includes both license texts.

## Replacing / updating

1. Download the unmodified font files from the sources above.
2. Update the byte counts and SHA-256 values in this file.
3. Keep `LICENSES/` in sync with the downloaded packages.
4. Update the internal `@font-face` mappings in `src/styles/app.css` only if file names change.
