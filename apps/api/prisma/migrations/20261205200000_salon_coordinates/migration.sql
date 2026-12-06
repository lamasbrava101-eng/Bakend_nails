-- Ubicación del local por coordenadas (aditiva). Sin datos previos: quedan NULL hasta que la administradora la configure.
ALTER TABLE "studio_config" ADD COLUMN "salon_lat" DOUBLE PRECISION;
ALTER TABLE "studio_config" ADD COLUMN "salon_lng" DOUBLE PRECISION;

-- La dirección y la referencia pasan a ser opcionales (se conserva el valor por defecto '').
ALTER TABLE "studio_config" ALTER COLUMN "exact_address" DROP NOT NULL;
ALTER TABLE "studio_config" ALTER COLUMN "arrival_reference" DROP NOT NULL;
