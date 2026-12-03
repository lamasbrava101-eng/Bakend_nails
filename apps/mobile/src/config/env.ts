const PROD_API_URL = 'https://frontend-nails.onrender.com/api/v1';

export const env = {
  apiUrl: (process.env.EXPO_PUBLIC_API_URL || PROD_API_URL).replace(/\/$/, ''),
  // Zona horaria del estudio para mostrar fechas/horas (la API trabaja en UTC)
  studioTimeZone: 'America/Guayaquil',
};
