BEGIN;

-- Habilitación del canal público, independiente del estado general activa.
-- Las profesionales existentes y las nuevas quedan sin habilitación pública
-- salvo una habilitación explícita posterior. La aplicación de esta regla
-- en las reservas públicas corresponde a A2.
ALTER TABLE public.profesionales
  ADD COLUMN reservable_publicamente boolean NOT NULL DEFAULT false;

COMMIT;
