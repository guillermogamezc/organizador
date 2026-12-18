// Cálculo de notas por ponderación, con subpartes.
// Asignatura -> partes (components): { id, name, weight %, minGrade, subs: [...] }
// Cada parte puede tener subpartes: { id, name, weight (% dentro de la parte), minGrade }
// Los exámenes y entregas se asignan a una parte sin subpartes o a una subparte.
// Si varias cosas van a la misma (p. ej. varios portafolios), se hace la media.

export const APROBADO = 5;

const round2 = (n) => Math.round(n * 100) / 100;
const num = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));

// Lista de "hojas": lo que puede recibir notas, con su peso real sobre 100.
export function leavesOf(subject) {
  const out = [];
  for (const c of subject.components || []) {
    const w = Number(c.weight) || 0;
    if (c.subs?.length) {
      for (const s of c.subs) {
        out.push({ id: s.id, name: s.name, fullName: `${c.name} › ${s.name}`, parentId: c.id,
          weight: (w * (Number(s.weight) || 0)) / 100, localWeight: Number(s.weight) || 0, minGrade: num(s.minGrade) });
      }
    } else {
      out.push({ id: c.id, name: c.name, fullName: c.name, parentId: null, weight: w, localWeight: w, minGrade: num(c.minGrade) });
    }
  }
  return out;
}

export function computeGrades(subject, exams, deliveries) {
  const comps = subject.components || [];
  const items = [...exams, ...deliveries].filter((i) => i.subjectId === subject.id);

  const leaves = leavesOf(subject).map((l) => {
    const mine = items.filter((i) => i.componentId === l.id);
    const graded = mine.filter((i) => typeof i.grade === 'number' && !isNaN(i.grade));
    const grade = graded.length ? graded.reduce((s, i) => s + i.grade, 0) / graded.length : null;
    return { ...l, grade: grade == null ? null : round2(grade), total: mine.length, pending: mine.length - graded.length };
  });

  const points = leaves.filter((l) => l.grade != null).reduce((s, l) => s + (l.weight / 100) * l.grade, 0);
  const gradedWeight = leaves.filter((l) => l.grade != null).reduce((s, l) => s + l.weight, 0);
  const openWeight = leaves.filter((l) => l.grade == null).reduce((s, l) => s + l.weight, 0);

  // Partes para mostrar (con sus subpartes)
  const parts = comps.map((c) => {
    const mine = leaves.filter((l) => (l.parentId || l.id) === c.id);
    const g = mine.filter((l) => l.grade != null);
    const wG = g.reduce((s, l) => s + l.weight, 0);
    const grade = wG ? round2(g.reduce((s, l) => s + l.weight * l.grade, 0) / wG) : null;
    return {
      id: c.id, name: c.name, weight: Number(c.weight) || 0, minGrade: num(c.minGrade),
      grade, pending: mine.some((l) => l.grade == null || l.pending),
      complete: mine.length > 0 && mine.every((l) => l.grade != null),
      subs: c.subs?.length ? mine : [],
      subsSum: (c.subs || []).reduce((s, x) => s + (Number(x.weight) || 0), 0),
      leaves: mine,
    };
  });

  // Mínimos no alcanzados (solo en lo que ya está cerrado)
  const failedMins = [
    ...leaves.filter((l) => l.grade != null && !l.pending && l.minGrade != null && l.grade < l.minGrade)
      .map((l) => ({ name: l.fullName })),
    ...parts.filter((p) => p.subs.length && p.complete && !p.pending && p.minGrade != null && p.grade < p.minGrade)
      .map((p) => ({ name: p.name })),
  ];

  const totalWeight = comps.reduce((s, c) => s + (Number(c.weight) || 0), 0);
  const subsOk = comps.every((c) => !c.subs?.length || Math.abs(c.subs.reduce((s, x) => s + (Number(x.weight) || 0), 0) - 100) < 0.01);

  let needed = null;
  let status = 'sin-datos';
  if (!leaves.length) status = 'sin-partes';
  else if (!gradedWeight) status = 'sin-notas';
  else if (openWeight === 0) {
    status = points >= APROBADO && !failedMins.length ? 'aprobado' : 'suspenso';
  } else {
    needed = (APROBADO - points) / (openWeight / 100);
    // Notas mínimas de lo que falta
    for (const l of leaves) if (l.grade == null && l.minGrade != null) needed = Math.max(needed, l.minGrade);
    for (const p of parts) {
      if (p.minGrade == null) continue;
      const open = p.leaves.filter((l) => l.grade == null);
      if (!open.length) continue;
      const pw = p.leaves.reduce((s, l) => s + l.weight, 0);
      const pts = p.leaves.filter((l) => l.grade != null).reduce((s, l) => s + l.weight * l.grade, 0);
      const ow = open.reduce((s, l) => s + l.weight, 0);
      if (ow > 0) needed = Math.max(needed, (p.minGrade * pw - pts) / ow);
    }
    needed = round2(Math.max(needed, 0));
    status = needed > 10 ? 'imposible' : needed <= 0 ? 'asegurado' : 'en-curso';
  }

  return {
    parts, leaves, totalWeight, subsOk,
    weightOk: Math.abs(totalWeight - 100) < 0.01,
    points: round2(points), gradedWeight,
    current: gradedWeight ? round2(points / (gradedWeight / 100)) : null,
    openWeight, needed, status, failedMins,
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
