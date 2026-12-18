// Cálculo de notas por ponderación.
// Cada asignatura tiene "partes" (components): { id, name, weight (%), minGrade (opcional) }.
// Cada examen o entrega puede ir asignado a una parte. La nota de una parte
// es la media de sus elementos con nota.

export const APROBADO = 5;

const round2 = (n) => Math.round(n * 100) / 100;

export function computeGrades(subject, exams, deliveries) {
  const comps = subject.components || [];
  const items = [...exams, ...deliveries].filter((i) => i.subjectId === subject.id);

  const parts = comps.map((c) => {
    const mine = items.filter((i) => i.componentId === c.id);
    const graded = mine.filter((i) => typeof i.grade === 'number' && !isNaN(i.grade));
    const grade = graded.length ? graded.reduce((s, i) => s + i.grade, 0) / graded.length : null;
    const pending = mine.length - graded.length;
    return {
      ...c,
      weight: Number(c.weight) || 0,
      minGrade: c.minGrade === '' || c.minGrade == null ? null : Number(c.minGrade),
      grade: grade == null ? null : round2(grade),
      total: mine.length,
      pending,
      // una parte cuenta como "cerrada" si tiene nota y no le queda nada pendiente
      closed: grade != null && pending === 0,
    };
  });

  const totalWeight = parts.reduce((s, p) => s + p.weight, 0);
  const withGrade = parts.filter((p) => p.grade != null);
  const points = withGrade.reduce((s, p) => s + (p.weight / 100) * p.grade, 0);
  const gradedWeight = withGrade.reduce((s, p) => s + p.weight, 0);
  const remaining = parts.filter((p) => !p.closed);
  // peso que todavía puede cambiar: partes sin nota completas + partes a medias
  const openWeight = parts.filter((p) => p.grade == null).reduce((s, p) => s + p.weight, 0);

  const failedMins = withGrade.filter((p) => p.closed && p.minGrade != null && p.grade < p.minGrade);

  let needed = null;
  let status = 'sin-datos';
  if (!parts.length) status = 'sin-partes';
  else if (!withGrade.length) status = 'sin-notas';
  else if (openWeight === 0) {
    status = points >= APROBADO && !failedMins.length ? 'aprobado' : 'suspenso';
  } else {
    needed = (APROBADO - points) / (openWeight / 100);
    const minsLeft = parts.filter((p) => p.grade == null && p.minGrade != null).map((p) => p.minGrade);
    if (minsLeft.length) needed = Math.max(needed, ...minsLeft);
    needed = round2(Math.max(needed, 0));
    status = needed > 10 ? 'imposible' : needed <= 0 ? 'asegurado' : 'en-curso';
  }

  return {
    parts,
    totalWeight,
    weightOk: Math.abs(totalWeight - 100) < 0.01,
    points: round2(points),
    gradedWeight,
    current: gradedWeight ? round2(points / (gradedWeight / 100)) : null,
    openWeight,
    needed,
    status,
    failedMins,
    remaining,
  };
}

export function gradeSummaryText(g) {
  switch (g.status) {
    case 'sin-partes': return 'Añade la ponderación para calcular la nota.';
    case 'sin-notas': return 'Todavía no hay notas.';
    case 'aprobado': return `Nota final: ${fmt(g.points)}. Aprobada.`;
    case 'suspenso':
      return g.failedMins.length
        ? `Nota: ${fmt(g.points)}. No llegas al mínimo en ${g.failedMins.map((p) => p.name).join(', ')}.`
        : `Nota final: ${fmt(g.points)}. Suspensa.`;
    case 'imposible': return `Necesitarías más de un 10 en lo que falta (${fmt(g.needed)}).`;
    case 'asegurado': return 'Ya tienes los puntos para el 5 (si cumples los mínimos).';
    case 'en-curso': return `Necesitas un ${fmt(g.needed)} de media en lo que falta para aprobar.`;
    default: return '';
  }
}

export function fmt(n) {
  if (n == null || isNaN(n)) return '–';
  return (Math.round(n * 100) / 100).toLocaleString('es-ES', { maximumFractionDigits: 2 });
}
