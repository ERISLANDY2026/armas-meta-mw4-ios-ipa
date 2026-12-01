# Armas Meta MW4

App iOS (IPA sin firmar) de uso doméstico: las armas meta de Warzone en
Call of Duty: Modern Warfare 4, con su clase exacta y visor 3D.

- **Dos secciones:** Fusiles de asalto meta y Subfusiles meta (tier
  superior de CODMunity).
- **Cada arma:** imagen a color del conjunto armado, nombre exacto del
  juego, sus accesorios del meta (imagen, tipo y nombre exacto) y el
  código de clase (con botón de copiar).
- **Visor 3D real** (WebGL/Three.js): la arma con sus 5 accesorios
  instalados, giro libre con el dedo y zoom. Los modelos son
  recreaciones con licencia usable (CC0/CC-BY) de las contrapartes
  reales de cada arma — nunca modelos extraídos del juego.
- **Actualización automática:** `meta.json` (raíz del repo) es el canal
  público que la app lee al abrir y al pulsar «BUSCAR ACTUALIZACIONES
  DE ARMAS META». Sin cambios muestra «No se encontraron nuevas metas».
  El workflow `meta-check.yml` revisa CODMunity varias veces al día y
  republica el JSON solo si el meta cambió.

## Fuente de datos

CODMunity (estadísticas y tasa de elección reales), contrastada con las
notas oficiales de parche de callofduty.com. Activision no publica un
meta oficial.

## Construcción

GitHub Actions (`build-ipa.yml`) compila con `xcodebuild` sin firma y
publica el IPA como artefacto. Bundle: `com.erislandy.armasmetamw4`.
