-- Se ejecuta solo la primera vez que se crea el volumen del contenedor.
-- Base separada para Vitest: las pruebas la vacían y re-siembran sin tocar nailstudio_dev.
CREATE DATABASE nailstudio_test OWNER nailstudio;
