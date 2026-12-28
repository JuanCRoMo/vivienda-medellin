# vivienda-medellin

Mapa de opciones de vivienda en el Valle de Aburrá (sin Bello), con:

- Pendiente del terreno calculada en el navegador con el modelo de elevación Terrarium (SRTM), en 4 clases: plano (< 4%), suave (4–8%), moderada (8–12%) y fuerte (≥ 12%).
- Barrios de Medellín (GeoMedellín) coloreados por pendiente media, estrato más común o comuna.
- Estrato por manzana (GeoMedellín) como capa.
- Municipios del área metropolitana, Metro, tranvía y cables (OpenStreetMap).
- Puntos de referencia: UNAL El Volador, Facultad de Minas y estación Sabaneta.
- Las opciones de `opciones.json`, con precio, barrio, pendiente, desnivel frente a la UNAL y distancias.

Es una página estática: `index.html`, `estilo.css`, `app.js` y `opciones.json`. No guarda teléfonos ni nombres de arrendadores.
