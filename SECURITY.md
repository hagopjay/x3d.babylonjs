# Security model

x3d.babylonjs opens files people did not write. What it does about that:

| risk | what the viewer does |
|---|---|
| `<Script>` nodes run JavaScript with the page's rights | Off for every file a user opens or fetches, same-origin URLs included (one origin such as `name.github.io` can serve many people's files). A banner names the count; **Run scripts** reloads the scene with them on. Only the built-in samples, the Node Zoo (names are sanitised to the zoo folder) are trusted. ClassicVRML `url "javascript:..."` scripts and scripts inside EXTERNPROTO files follow the same switch. The `<x3d-babylon>` element runs scripts only with its `trusted` attribute. |
| `Anchor url="javascript:..."` | Never followed (engine rule, x3d.loom). Other Anchor URLs are reported as a note, not navigated. |
| XML entity expansion ("billion laughs") | A DOCTYPE with an internal `<!ENTITY` subset is refused before parsing. |
| gzip / zip bombs | `.x3dz` and `.gz` stop at 1 GB unpacked; a `.zip` at 20,000 entries or 1 GB; a single input at 512 MB. Inline files: 32 MB (128 MB unzipped), 8 levels, 512 loads per world (engine). |
| path traversal in a `.zip` | Entry names are normalised; `..` cannot leave the bundle. Resolved assets become `blob:` URLs. |
| fetching | `?url=` and Open URL fetch with `credentials: 'omit'`; only http(s), blob and data URLs. The body is read in chunks and dropped as soon as it passes 512 MB, whatever Content-Length says. EXTERNPROTO files: 32 MB each, 4 levels. |
| gzip without `DecompressionStream` | The fallback inflates in 64 kB steps and stops at the limit (it no longer allocates the whole output before checking). |

Report a problem through a private GitHub security advisory on the repository.
