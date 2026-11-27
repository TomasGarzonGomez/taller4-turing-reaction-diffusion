# Taller 4 — Reacción–difusión de Turing sobre Mario (p5.js)

## Cómo ejecutarlo

El sketch carga `source/Mario.obj` y las texturas con `fetch`, así que **no funciona abriendo `index.html` con doble clic** (`file://`). Hay que servir la carpeta:

```powershell
python -m http.server 8000
```

y abrir <http://localhost:8000>. (También sirve la extensión *Live Server* de VS Code.)

## Archivos

| Archivo | Contenido |
|---|---|
| `index.html` | Página: canvas + panel de controles. Carga p5.js 1.11.1 desde CDN. |
| `sketch.js` | Lector OBJ, simulación, render y la interfaz. |
| `shaders.js` | Shaders GLSL: paso Gray-Scott, semillas, vista previa y Phong. |
| `style.css` | Estilos del panel. |

## Qué hace

1. **Reacción–difusión (Gray-Scott)**: se simula en la GPU con dos framebuffers flotantes (ping-pong), usando la misma fórmula y el mismo laplaciano 3×3 del tutorial de Karl Sims:
   - A' = A + (Da·∇²A − A·B² + f·(1−A))·Δt
   - B' = B + (Db·∇²B + A·B² − (k+f)·B)·Δt

   Los bordes son toroidales, así que la textura se repite sin costuras.
2. **Modelo OBJ con UV**: `Mario.obj` tiene 8 sub-mallas, y cada una ocupa un mosaico UV distinto (u = 0…8). El lector propio crea un `p5.Geometry` por sub-malla y el shader usa `fract(uv)` para muestrear tanto la textura original como la de Turing.
3. **Iluminación de Phong** (por fragmento, en espacio de cámara): `I = ka·Ia·C + kd·(N·L)·Il·C + ks·(R·V)^n·Il`.
4. **Botones para personalizar**: presets de patrón (manchas, laberinto, gusanos, agujeros, ondas, rayas), sliders f/k/Da/Db, paletas de animales y selectores de color, umbral/suavidad, modo de aplicación (reemplazar, manchas sobre la textura original, multiplicar), qué partes reciben el patrón, controles de Phong (ka, kd, ks, n, colores, ángulo/altura de la luz y activar/desactivar cada componente), pintar semillas con el mouse en la vista 2D, exportar la textura en PNG y hacer capturas.

| Sub-malla | Parte | Textura |
|---|---|---|
| submesh_0 | Gorra | `0x3b7d69bc.png` |
| submesh_1 | Pelo y bigote | `0x39b36443.png` |
| submesh_2 | Guantes | `0x4c506d2f.png` |
| submesh_3 | Ojos | `0x95852189.png` |
| submesh_4 | Overol | `0xbc4e9ae5.png` |
| submesh_5 | Camisa | `0x96b71089.png` |
| submesh_6 | Zapatos | `0x54faa61.png` |
| submesh_7 | Cara y piel | `0x73e72eb1.png` |

## Uso de inteligencia artificial

Este proyecto se desarrolló con ayuda de inteligencia artificial, concretamente **Claude** (Anthropic), usado mediante Claude Code. La IA apoyó la escritura del código (simulación Gray-Scott en shaders, lector OBJ, iluminación de Phong e interfaz), la depuración y esta documentación. Todo el resultado fue revisado y probado por el autor.
