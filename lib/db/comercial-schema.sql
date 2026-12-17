-- Proyección comercial (fase 1): el presupuesto de colocación de cada año y,
-- si alguien autorizado las captura, las metas por canal. Lo real (lo
-- colocado) no se guarda aquí: sale de SIAC y de los negocios del CRM.
-- Idempotente: se puede volver a correr sin riesgo.

-- Un presupuesto por año. meta_anual_*: el objetivo del año; los meses tienen
-- que sumar exactamente eso (lo revisa la app al guardar).
CREATE TABLE IF NOT EXISTS com_presupuestos (
  anio INTEGER PRIMARY KEY CHECK (anio BETWEEN 2020 AND 2100),
  meta_anual_colocacion NUMERIC(14, 2) NOT NULL CHECK (meta_anual_colocacion >= 0),
  meta_anual_contratos INTEGER NOT NULL CHECK (meta_anual_contratos >= 0),
  notas TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- La meta de cada mes. Los trimestres y el año se calculan sumando meses.
CREATE TABLE IF NOT EXISTS com_presupuesto_meses (
  anio INTEGER NOT NULL REFERENCES com_presupuestos(anio) ON DELETE CASCADE,
  mes SMALLINT NOT NULL CHECK (mes BETWEEN 1 AND 12),
  colocacion NUMERIC(14, 2) NOT NULL CHECK (colocacion >= 0),
  contratos INTEGER NOT NULL CHECK (contratos >= 0),
  PRIMARY KEY (anio, mes)
);

-- Metas por canal: opcionales, solo las que alguien autorizado capture.
-- Cada canal se captura por año ('anio'), por trimestre ('q1'..'q4') o por
-- mes ('m01'..'m12'); un canal usa una sola de las tres en el mismo año.
-- contratos NULL = sin meta de contratos para ese canal.
CREATE TABLE IF NOT EXISTS com_metas_canal (
  anio INTEGER NOT NULL REFERENCES com_presupuestos(anio) ON DELETE CASCADE,
  canal TEXT NOT NULL CHECK (canal IN ('inbound', 'outbound', 'brokers', 'referidos', 'renovaciones', 'otros')),
  periodo TEXT NOT NULL CHECK (periodo ~ '^(anio|q[1-4]|m(0[1-9]|1[0-2]))$'),
  colocacion NUMERIC(14, 2) NOT NULL CHECK (colocacion >= 0),
  contratos INTEGER CHECK (contratos >= 0),
  PRIMARY KEY (anio, canal, periodo)
);

ALTER TABLE com_presupuestos ENABLE ROW LEVEL SECURITY;
ALTER TABLE com_presupuesto_meses ENABLE ROW LEVEL SECURITY;
ALTER TABLE com_metas_canal ENABLE ROW LEVEL SECURITY;
-- Cerradas para la API pública de Supabase (también lo hace security.sql).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON com_presupuestos, com_presupuesto_meses, com_metas_canal FROM anon, authenticated;
  END IF;
END $$;

-- Presupuesto comercial 2027 (el que aprobó la dirección). Solo se carga si
-- todavía no existe: volver a correr este archivo no pisa lo que se haya
-- editado desde Comercial → Proyección comercial → Objetivos.
INSERT INTO com_presupuestos (anio, meta_anual_colocacion, meta_anual_contratos, notas, created_by)
VALUES (2027, 70000000, 40, 'Presupuesto comercial 2027 inicial.', 'carga-inicial')
ON CONFLICT (anio) DO NOTHING;

INSERT INTO com_presupuesto_meses (anio, mes, colocacion, contratos)
SELECT 2027, m.mes, m.colocacion, m.contratos
FROM (VALUES
  (1, 5000000, 3), (2, 4500000, 3), (3, 4500000, 2),
  (4, 7000000, 4), (5, 6500000, 4), (6, 6500000, 4),
  (7, 5000000, 3), (8, 5000000, 3), (9, 6000000, 3),
  (10, 7500000, 4), (11, 7000000, 4), (12, 5500000, 3)
) AS m(mes, colocacion, contratos)
WHERE NOT EXISTS (SELECT 1 FROM com_presupuesto_meses WHERE anio = 2027)
ON CONFLICT (anio, mes) DO NOTHING;
