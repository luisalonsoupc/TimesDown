# TimesDown

Juego de palabras por equipos, preparado para desplegar como servicio web en Render.

## Desarrollo local

Requiere Node.js 20 o superior.

```sh
npm install
npm start
```

Abre `http://localhost:3000` en el navegador. Para probar partidas entre varios equipos, abre la dirección en varios teléfonos o pestañas y únete con el código que aparece al crear la partida.

## Despliegue en Render

1. Sube este proyecto a un repositorio Git.
2. En Render, crea un **Blueprint** y selecciona el repositorio. Render leerá `render.yaml`.
3. Espera a que termine el despliegue y abre la URL asignada al servicio.

Las partidas se guardan en memoria en el proceso del servidor. Si el servicio se reinicia o se despliega una nueva versión, las partidas activas se perderán. Usa una única instancia del servicio para mantener sincronizados los equipos.

## Modos de juego

- **Cada equipo con su móvil:** crea la partida en un teléfono y comparte el código para que se una cada equipo con su propio dispositivo.
- **Un solo móvil:** crea los equipos en el mismo teléfono; el dispositivo irá mostrando el turno del equipo correspondiente.

En ambos modos, el equipo al que le toca confirma el inicio de su turno y el marcador parcial solo aparece entre turnos. Al completar una fase se anuncia que empieza la siguiente con las mismas palabras en un orden aleatorio diferente. Durante la ronda se puede pausar y reanudar; la palabra se oculta mientras está en pausa. Se puede salir de una partida con confirmación. Las palabras falladas no se repiten al mismo equipo en ese turno, pero siguen disponibles para otros equipos o turnos de la fase hasta que alguien las acierte.

Las partidas abiertas aparecen en la lista para unirse, aunque también se puede escribir el código manualmente. Cada partida selecciona palabras al azar de `data/words.json` y, para Familiar, de `data/familiar-extra.json`. El modo Familiar dispone ahora de 659 palabras únicas; las mismas seleccionadas se utilizan en las tres fases.
