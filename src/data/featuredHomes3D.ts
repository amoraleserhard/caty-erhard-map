export interface FeaturedHome3D {
  id: string;
  zoneId: number;
  title: string;
  neighborhoodLabel: string;
  positionWorld: [number, number, number];
  glbUrl?: string;
  privacyConsentSigned: boolean;
  consentReference?: string;
  summary: string;
  whatsappPrompt: string;
  listingId?: string;
}

/**
 * Equipo de Caty: antes de publicar, verifica la autorización firmada para
 * mostrar el modelo y su ubicación en el mapa público. El interés expresado
 * por WhatsApp no es una autorización. Guarda el documento fuera del sitio.
 *
 * Exporta de Blender un GLB con el origen al nivel del suelo y la escala del
 * mapa (una unidad equivale a cinco metros). Ponlo en public/models/ y agrega
 * una sola entrada con glbUrl, positionWorld [x, y, z], los textos aprobados
 * y privacyConsentSigned en true. Usa solo un folio anónimo en consentReference.
 * Nunca incluyas datos privados ni borradores aquí. Al retirar el permiso,
 * elimina tanto la entrada como el archivo y vuelve a publicar.
 */
export const FEATURED_HOMES_3D: FeaturedHome3D[] = [];

export function getApprovedFeaturedHomes3D() {
  return FEATURED_HOMES_3D.filter(home => home.privacyConsentSigned === true);
}
