# Test fixtures

Run `pnpm tsx scripts/make-fixtures.ts` to regenerate every file in this directory. The script needs the `sculta` CLI (0.4.7) on the path.

Triangle counts come from `sculta inspect --json --unit mm <file>`, field `invariants.tris`.

| File               | Created by                                                                                                                                             | Triangles      | Purpose                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- | ---------------------------------------------------------- |
| `cube.glb`         | `sculta eval --strict --out cube.glb` with `units("mm")` and `box(20, 20, 20)`                                                                         | 12             | Valid GLB. Smallest happy path.                            |
| `chair.glb`        | `sculta eval --strict --out chair.glb` with a union of one seat, one back, and 4 legs                                                                  | 86             | Valid GLB with several parts.                              |
| `external-uri.glb` | `@gltf-transform/core` writes a GLB with one texture. The script then adds the external `uri` `https://example.invalid/outside.png` to the JSON chunk. | not recorded   | Invalid GLB. The validator must reject the external `uri`. |
| `not-a-glb.glb`    | Plain text written by the script                                                                                                                       | not applicable | Invalid GLB. The magic bytes are wrong.                    |
| `reference.png`    | `sharp`. A 64 by 48 PNG with an EXIF Copyright tag.                                                                                                    | not applicable | Valid image. Re-encoding must remove the EXIF data.        |
| `evil.svg`         | Text written by the script. It has a `script` element.                                                                                                 | not applicable | Image upload that the worker must reject.                  |
