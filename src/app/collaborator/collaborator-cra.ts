import type { CraStatus } from '../cra/cra.service';

export const craStatusLabels: Record<CraStatus, string> = {
  BROUILLON: 'Brouillon',
  SOUMIS: 'Soumis',
  REJETE: 'Rejeté',
  VALIDE: 'Validé'
};

export const craDays = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2 });
const monthLabel = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' });
export const craMonths = Array.from({ length: 12 }, (_, month) =>
  monthLabel.format(new Date(Date.UTC(2000, month, 1))));
