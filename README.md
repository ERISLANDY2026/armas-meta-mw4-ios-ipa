# Armas Meta MW4

App iOS (IPA sin firmar) de uso doméstico: las armas meta de Warzone en
Call of Duty: Modern Warfare 4, con su clase exacta, visor 3D,
estadísticas reales y comparador.

## v1.2 — Biblioteca interna completa

- **Biblioteca preseteada en la app:** las 15 armas del arsenal actual
  (9 fusiles de asalto + 6 subfusiles, inventario de CODMunity), cada
  una con su modelo 3D reconstruido por nosotros (nunca archivos de
  Activision), su imagen renderizada desde ese mismo modelo con su
  clase montada, sus accesorios y su código de clase.
- **Selección meta sin reinstalar:** la pantalla principal muestra las
  armas meta vigentes; el canal `meta.json` solo dice cuáles son
  (regla: tasa de elección de Warzone ≥ 1% según CODMunity) y la app
  compone la selección desde su biblioteca interna. El resto de la
  biblioteca sigue accesible con su ficha completa.
- **Camo cósmico animado incrustado:** en el visor 3D la nebulosa
  fluye dentro de la superficie del modelo (textura animada), sin
  humo ni efectos fuera del arma. Paleta distinta por arma. Se apaga
  con su botón y respeta «Reducir movimiento» (queda estático).
- **Estadísticas reales (CODMunity):** TTK por distancia del arma
  base y de su clase n.º 1, cadencia, velocidad de bala, alcance
  hitscan, cargador, ADS, recarga y EaseScore. Lo que la fuente no
  publica (daño por bala) se omite, no se inventa. El robot del canal
  las refresca junto con las clases.
- **Comparador lado a lado:** dos armas cualesquiera de la
  biblioteca con las mismas cifras y la mejor de cada fila marcada.
- **Interfaz de lujo:** fondo animado de gradientes (solo
  transform/opacity), botones de cristal con borde luminoso y brillo,
  acabado premium en todas las pantallas. Con «Reducir movimiento»
  el fondo queda suave y casi estático, sin perder el aspecto.

## Datos y actualización

`meta.json` (raíz del repo) es el canal público que la app lee al
abrir y al pulsar «BUSCAR ACTUALIZACIONES DE ARMAS META». El robot
`scripts/check_meta.py` (GitHub Actions, 4 veces al día) revisa
CODMunity y republica el JSON solo si algo cambió: clases, códigos,
tasas, estadísticas y la selección meta (`meta_ids`). Un arma
totalmente nueva llegaría como paquete de datos por el canal, no
como IPA nuevo.

## Fuente de datos

CODMunity (clases, estadísticas y tasa de elección reales),
contrastada con las notas oficiales de parche de callofduty.com.
Activision no publica un meta oficial.

## Construcción

Codemagic (workflow `ios-unsigned-ipa` de `codemagic.yaml`) compila
con `xcodebuild` sin firma y publica el IPA como artefacto.
Bundle: `com.erislandy.armasmetamw4`. Versión actual: 1.2 (build 3).
