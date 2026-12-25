# Changelog

Todos los cambios notables en este proyecto serán documentados en este archivo.

## [3.1.0] - 2026-12-26

### Cambiado
- Formulario de recuerdo: «¿Con quién estabas?», «Fotos, vídeos y audios» y «Etiquetas» son ahora plegables (como «Sensaciones»), con un contador de lo que contienen.
- Nuevo orden: tras «¿Dónde fue?» van «¿Con quién estabas?», «Fotos, vídeos y audios» y «Etiquetas». Cerrados al escribir un recuerdo nuevo; al editar se abren solos los que tienen contenido.

## [3.0.1] - 2026-12-25

### Corregido
- Al añadir una foto, vídeo o audio a un recuerdo nuevo, «Guardar recuerdo» seguía desactivado. Ahora los adjuntos cuentan como cambio.
- Al editar un recuerdo y añadir o quitar un adjunto, «Guardar recuerdo» también se activa y avisa de que el archivo ya está añadido.
- Los adjuntos muestran miniatura (foto, o primer fotograma del vídeo) en el formulario.

## [3.0.0] - 2026-12-25 - Varios adjuntos y recuerdos compartidos con el círculo

### Added
- Cada recuerdo admite varias fotos, vídeos y audios (hasta 30): se añaden y se quitan al escribir, al editar y en la revisión de un recuerdo creado con voz, foto o vídeo.
- Alias para todas las cuentas (las de correo lo eligen en el Perfil) y campo "alias" al añadir o editar una persona del círculo.
- Invitaciones: la persona invitada decide si participa (aceptar / no, gracias) y puede dejar de participar o volver cuando quiera. Aviso en Inicio cuando hay invitaciones pendientes.
- Compartir un recuerdo con las personas conectadas que tú elijas, recuerdo a recuerdo (nada se comparte solo).
- Pestaña "Compartidos conmigo": ver el recuerdo con sus archivos y añadir aportaciones propias (texto, fotos, vídeos, audios). El dueño las ve y puede quitarlas; el recuerdo sigue siendo suyo.
- `tests/sharing.test.js` (`npm test`): 29 comprobaciones de extremo a extremo con base de datos temporal.

### Changed
- Si se retira el permiso o se quita a alguien del círculo, deja de ver los recuerdos al instante; sus aportaciones se quedan.
- El modo privado también oculta los archivos en los recuerdos compartidos.
- Las aportaciones de otras personas nunca aparecen en los enlaces públicos del resumen.

## [2.2.2] - 2026-11-26 - Compatible con Windows

### Added
- `Iniciar Memorias.bat` y `Probar en movil.bat`: equivalentes para Windows de los `.command` (descargan Node.js y el túnel dentro de la carpeta, sin permisos de administrador).

## [2.2.1] - 2026-11-26 - Mejora UX menor

### Changed
- Inicio: los botones de crear recuerdo pasan a "Hacer foto", "Grabar vídeo" y "Escribir", de modo que foto y vídeo quedan justo encima de "Subir un archivo" (Foto, Vídeo).

## [2.2.0] - 2026-11-26 - Sensaciones, alias y recuperar contraseña

### Added
- Sensaciones opcionales en cada recuerdo (música, olor, sabor), agrupadas en un único campo de texto libre dentro de un desplegable; también se encuentran con el buscador.
- Acceso con correo **o alias** (los usuarios actuales no cambian).
- "¿Has olvidado tu contraseña?": fecha de nacimiento + fecha exacta y lugar/persona de un recuerdo al azar; un intento por reto y bloqueo tras 5 fallos.
- © discreto en la pantalla de entrada y en el Perfil.

### Changed
- La presentación `.pptx` deja de subirse a GitHub (`.gitignore`).

## [2.1.3] - 2026-11-16 - Propiedad intelectual

### Changed
- Licencia: de MIT (titular erróneo) a software propietario, todos los derechos reservados a Jorge Gómez Zardaín.
- Avisos de copyright en cabeceras del código, app (Perfil), presentación web, package.json (`UNLICENSED`, privado) y README.

### Added
- `NOTICE` con licencias de componentes de terceros (dependencias, qrcode.js, Nunito, modelos Whisper/CLIP).
- `docs/PROPIEDAD-INTELECTUAL.md`: guía de medidas y de registro.

## [2.1.2] - 2026-11-07 - Doc actualizada

### Added
- Presentación web y PowerPoint: nueva sección "Un círculo íntimo, no un escaparate", que contrasta el concepto de Mi Círculo del Tiempo con la lógica de exposición de las redes sociales.

## [2.1.1] - 2026-11-07

### Fixed
- Scripts de arranque (`.command`): se restaura el permiso de ejecución.

## [2.1.0] - 2026-11-07 - Nuevo nombre

### Changed
- La aplicación pasa a llamarse **Mi Círculo del Tiempo** (app, presentación web, PowerPoint y documentación).
- Debajo de cada buscador (Recuerdos y Línea de vida) aparece una frase que explica qué se está mostrando: búsqueda, filtros, orden y, en la línea de vida, la etapa o periodo seleccionado.

## [2.0.2] - 2026-11-05

### Changed
- Perfil: "Cambiar foto" y "Quitar foto" vuelven a un tamaño pequeño y con el mismo aspecto.

## [2.0.1] - 2026-11-05

### Changed
- Perfil: "Quitar foto" con el mismo aspecto que "Cambiar foto".

## [2.0.0] - 2026-11-05 (Release candidate)

### Added
- Modo privado (sustituye a "Ocultar mi edad"): no muestra la edad y cambia fotos, vídeos y audios por un icono de candado en toda la app y en el resumen compartido (los archivos dejan de servirse por el enlace). Icono "i" con la explicación.

### Changed
- Saludo "Hola xxx" de Inicio más legible (verde oscuro sobre franja translúcida).

## [1.2.0] - 2026-11-04 (Release candidate)

### Added
- Registro con casilla obligatoria de condiciones de uso y política de privacidad (ventana con texto borrador); se guarda la fecha de aceptación.
- Botón "ver contraseña" propio en registro y cambio de contraseña.
- Botón de registro/acceso deshabilitado hasta completar correctamente los datos obligatorios.
- Hechos históricos ampliados (226): guerras, deporte, libros Nobel y películas.
- Primer fotograma del vídeo en "¿Te acuerdas de este día?".
- Anexo técnico (`docs/ANEXO-TECNICO.md`).

### Changed
- Fecha de fotos y vídeos: si el metadato y el nombre no coinciden, se propone el metadato.
- "Últimos recuerdos añadidos" con los mismos iconos de tipo que el listado de recuerdos.
- Sin botón "Cerrar" mientras se procesa un audio.
- Resumen "Amable" sustituido por "Literario"; categorías Deporte, Aniversario y Turismo; sentimiento "Emocionado" retirado.

### Fixed
- Fondo transparente al hacer scroll en la pantalla de revisión en móvil.
- Casilla de condiciones mal formateada.

### Documentation
- README actualizado.

## [1.0.0] - 2026-09-08

### ✨ Added
- MVP funcional completo
- Backend API REST con Express.js
- Base de datos SQLite local
- 6 endpoints CRUD completos (POST, GET, PUT, DELETE)
- Frontend SPA con vanilla JavaScript
- Sistema de etiquetas dinámicas
- Categorización de memorias
- Mood tracking (5 estados)
- Estadísticas en tiempo real
- Validación de entrada
- UI responsiva y moderna
- Health check endpoint

### 🔧 Changed
- Decisión arquitectónica: SQLite para desarrollo local (Supabase para producción)
- Frontend: vanilla JS sin dependencias externas

### 🐛 Fixed
- Problemas de conectividad en sandbox
- Error de I/O en SQLite
- Permisos de archivo en entorno de desarrollo

### 📚 Documentation
- README.md completo
- API.md con ejemplos
- SETUP.md con instrucciones
- ARCHITECTURE.md con decisiones técnicas
- README-SESSION.md con detalles de desarrollo

## [0.1.0] - 2026-07-30

### Initial Setup
- Estructura del proyecto
- Stack definido (Node + Express + SQLite → Supabase)
- Configuración de Supabase
- Schema SQL creado
- Variables de entorno

---

## Próximas versiones

### [1.1.0] - Previsto Q4 2026
- [ ] Upload de fotos
- [ ] Búsqueda full-text
- [ ] Exportar/Importar datos
- [ ] Integración con Supabase

### [2.0.0] - Previsto 2027
- [ ] Autenticación real
- [ ] Multi-usuario
- [ ] Apps móvil (React Native)
- [ ] Colaboración en tiempo real

---

## Convenciones de Versionado

Este proyecto sigue [Semantic Versioning](https://semver.org/):

- **MAJOR**: Cambios incompatibles
- **MINOR**: Nuevas funcionalidades compatibles
- **PATCH**: Bug fixes

## Cómo contribuir

Ver [CONTRIBUTING.md](docs/CONTRIBUTING.md) para instrucciones detalladas.
