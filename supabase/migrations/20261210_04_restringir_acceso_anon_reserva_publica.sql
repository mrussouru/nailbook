BEGIN;

REVOKE ALL PRIVILEGES ON TABLE public.servicios FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.profesionales FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.profesionales_servicios FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.turnos FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.clientes FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.horarios_profesionales FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.licencias_profesionales FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.solicitudes_reserva_publica FROM anon;

REVOKE EXECUTE ON FUNCTION public.horarios_ocupados(date) FROM anon;

GRANT EXECUTE ON FUNCTION public.catalogo_reservas_publicas()
  TO anon;

GRANT EXECUTE ON FUNCTION public.disponibilidad_publica(text, date, uuid)
  TO anon;

GRANT EXECUTE ON FUNCTION public.crear_turno_publico(
  uuid,
  text,
  text,
  text,
  date,
  time without time zone,
  uuid,
  text
) TO anon;

COMMIT;
