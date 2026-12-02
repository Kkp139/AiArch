export interface FilenameValidationResult {
  valid: boolean;
  categoryCode: string;
  errorMessage?: string;
  suggestedRename?: string;
}

export const FILENAME_FORMAT_HINT = '[ProjectCode]_[Category]_[SubCategory]_[FileName].[ext]';

const CATEGORY_MAP: Record<string, string> = {
  sitedrgs: '01_SITE_DRGS',
  site: '01_SITE_DRGS',
  site_ctx: '01_SITE_DRGS',
  sitectx: '01_SITE_DRGS',
  arch_plans: '01_SITE_DRGS',
  archplans: '01_SITE_DRGS',
  '01': '01_SITE_DRGS',
  '01_site_drgs': '01_SITE_DRGS',

  zoningplanning: '02_ZONING_PLANNING',
  zoning: '02_ZONING_PLANNING',
  zon_diag: '02_ZONING_PLANNING',
  zondiag: '02_ZONING_PLANNING',
  '02': '02_ZONING_PLANNING',
  '02_zoning_planning': '02_ZONING_PLANNING',

  spaceobject: '03_SPACE_OBJECT_DESIGN',
  space: '03_SPACE_OBJECT_DESIGN',
  sketch: '03_SPACE_OBJECT_DESIGN',
  mass_std: '03_SPACE_OBJECT_DESIGN',
  massstd: '03_SPACE_OBJECT_DESIGN',
  '03': '03_SPACE_OBJECT_DESIGN',
  '03_space_object_design': '03_SPACE_OBJECT_DESIGN',

  completeset: '04_COMPLETE_SET_DRGS',
  schematic: '04_COMPLETE_SET_DRGS',
  pres_dck: '04_COMPLETE_SET_DRGS',
  presdck: '04_COMPLETE_SET_DRGS',
  '04': '04_COMPLETE_SET_DRGS',
  '04_complete_set_drgs': '04_COMPLETE_SET_DRGS',

  materialselection: '05_MATERIAL_SELECTION',
  materials: '05_MATERIAL_SELECTION',
  mood_brd: '05_MATERIAL_SELECTION',
  moodbrd: '05_MATERIAL_SELECTION',
  '05': '05_MATERIAL_SELECTION',
  '05_material_selection': '05_MATERIAL_SELECTION',

  '3dimages': '06_3D_IMAGES',
  renders: '06_3D_IMAGES',
  '06': '06_3D_IMAGES',
  '06_3d_images': '06_3D_IMAGES',

  civildrgs: '07_CIVIL_DRGS',
  civil: '07_CIVIL_DRGS',
  struct_dwg: '07_CIVIL_DRGS',
  structdwg: '07_CIVIL_DRGS',
  land_civ: '07_CIVIL_DRGS',
  landciv: '07_CIVIL_DRGS',
  '07': '07_CIVIL_DRGS',
  '07_civil_drgs': '07_CIVIL_DRGS',

  plumbingdrgs: '08_PLUMBING_DRGS',
  plumbing: '08_PLUMBING_DRGS',
  plumb_san: '08_PLUMBING_DRGS',
  plumbsan: '08_PLUMBING_DRGS',
  '08': '08_PLUMBING_DRGS',
  '08_plumbing_drgs': '08_PLUMBING_DRGS',

  firedrgs: '09_FIRE_DRGS',
  fire: '09_FIRE_DRGS',
  permits: '09_FIRE_DRGS',
  '09': '09_FIRE_DRGS',
  '09_fire_drgs': '09_FIRE_DRGS',

  hvacdrgs: '10_HVAC_DRGS',
  hvac: '10_HVAC_DRGS',
  hvac_duct: '10_HVAC_DRGS',
  hvacduct: '10_HVAC_DRGS',
  '10': '10_HVAC_DRGS',
  '10_hvac_drgs': '10_HVAC_DRGS',

  flooringdrgs: '11_FLOORING_DRGS',
  flooring: '11_FLOORING_DRGS',
  '11': '11_FLOORING_DRGS',
  '11_flooring_drgs': '11_FLOORING_DRGS',

  ceilingdrgs: '12_CEILING_DRGS',
  ceiling: '12_CEILING_DRGS',
  '12': '12_CEILING_DRGS',
  '12_ceiling_drgs': '12_CEILING_DRGS',

  electricaldrgs: '13_ELECTRICAL_DRGS',
  electrical: '13_ELECTRICAL_DRGS',
  elec_lay: '13_ELECTRICAL_DRGS',
  eleclay: '13_ELECTRICAL_DRGS',
  '13': '13_ELECTRICAL_DRGS',
  '13_electrical_drgs': '13_ELECTRICAL_DRGS',

  wallelevation: '14_WALL_ELEVATION',
  elevation: '14_WALL_ELEVATION',
  int_det: '14_WALL_ELEVATION',
  intdet: '14_WALL_ELEVATION',
  '14': '14_WALL_ELEVATION',
  '14_wall_elevation': '14_WALL_ELEVATION',

  elementdrgs: '15_ELEMENT_DRGS',
  elements: '15_ELEMENT_DRGS',
  boq: '15_ELEMENT_DRGS',
  '15': '15_ELEMENT_DRGS',
  '15_element_drgs': '15_ELEMENT_DRGS',

  other: '16_OTHER',
  '16': '16_OTHER',
  '16_other': '16_OTHER',
};

export interface DrawingFolderOption {
  id: string;
  code: string;
  name: string;
  phase: 'CONCEPT' | 'CONSTRUCTION' | 'OTHER';
  token: string;
}

export const DRAWING_FOLDER_CATALOG: DrawingFolderOption[] = [
  { id: '01_SITE_DRGS', code: '01', name: 'Site Drawings & Topography', phase: 'CONCEPT', token: 'SITE' },
  { id: '02_ZONING_PLANNING', code: '02', name: 'Zoning & Space Planning', phase: 'CONCEPT', token: 'ZONING' },
  { id: '03_SPACE_OBJECT_DESIGN', code: '03', name: 'Space & Object Studies', phase: 'CONCEPT', token: 'SPACE' },
  { id: '04_COMPLETE_SET_DRGS', code: '04', name: 'Complete Architectural Package', phase: 'CONCEPT', token: 'COMPLETESET' },
  { id: '05_MATERIAL_SELECTION', code: '05', name: 'Material Selection & Moodboards', phase: 'CONCEPT', token: 'MATERIALS' },
  { id: '06_3D_IMAGES', code: '06', name: '3D Photorealistic CGI Renders', phase: 'CONCEPT', token: '3DIMAGES' },
  { id: '07_CIVIL_DRGS', code: '07', name: 'Civil Footing & Columns', phase: 'CONSTRUCTION', token: 'CIVIL' },
  { id: '08_PLUMBING_DRGS', code: '08', name: 'Plumbing & Drainage', phase: 'CONSTRUCTION', token: 'PLUMBING' },
  { id: '09_FIRE_DRGS', code: '09', name: 'Fire Hydrant & Safety', phase: 'CONSTRUCTION', token: 'FIRE' },
  { id: '10_HVAC_DRGS', code: '10', name: 'HVAC Ducting & Chilled Water', phase: 'CONSTRUCTION', token: 'HVAC' },
  { id: '11_FLOORING_DRGS', code: '11', name: 'Flooring & Finishes', phase: 'CONSTRUCTION', token: 'FLOORING' },
  { id: '12_CEILING_DRGS', code: '12', name: 'Reflected Ceiling & Lighting', phase: 'CONSTRUCTION', token: 'CEILING' },
  { id: '13_ELECTRICAL_DRGS', code: '13', name: 'Electrical SLD & Conduit', phase: 'CONSTRUCTION', token: 'ELECTRICAL' },
  { id: '14_WALL_ELEVATION', code: '14', name: 'Wall Elevations & Sections', phase: 'CONSTRUCTION', token: 'ELEVATION' },
  { id: '15_ELEMENT_DRGS', code: '15', name: 'Joinery & Element Details', phase: 'CONSTRUCTION', token: 'ELEMENTS' },
  { id: '16_OTHER', code: '16', name: 'Other Reference & Handover', phase: 'OTHER', token: 'OTHER' },
];

/**
 * Converts any user-selected filename (e.g. "Kirti Oct 2026.pdf") into the backend's
 * expected [ProjectCode]_[CategoryToken]_Sheet_[OriginalName].[ext] routing format.
 */
export function buildRoutedDrawingFilename(
  originalFilename: string,
  projectCode: string,
  folderIdOrToken: string
): string {
  const safeProj = (projectCode || 'PROJ').trim().replace(/\s+/g, '');
  const folder =
    DRAWING_FOLDER_CATALOG.find(
      (f) => f.id === folderIdOrToken || f.token.toLowerCase() === folderIdOrToken.toLowerCase()
    ) || DRAWING_FOLDER_CATALOG[0];

  const dotIdx = originalFilename.lastIndexOf('.');
  const ext = dotIdx > 0 ? originalFilename.slice(dotIdx).toLowerCase() : '.pdf';
  const rawBase = dotIdx > 0 ? originalFilename.slice(0, dotIdx) : originalFilename;
  const sanitizedBase =
    rawBase
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Drawing';

  return `${safeProj}_${folder.token}_Sheet_${sanitizedBase}${ext}`;
}

export function getFilenameFormatExample(projectCode?: string): string {
  const safeProj = (projectCode || 'AF-VILLA').replace(/\s+/g, '');
  return `${safeProj}_SITE_Main_Plan.pdf (or ${safeProj}_OTHER_Ref_Notes.pdf for 03 Other)`;
}

/**
 * Validates drawing/vault filenames strictly against [ProjectCode]_[Category]_[SubCategory]_[FileName].[ext]
 * without any automatic fallback to 03_OTHER / 16_OTHER.
 */
export function parseDrawingFilename(filename: string, projectCode?: string): FilenameValidationResult {
  const dotIdx = filename.lastIndexOf('.');
  const ext = dotIdx > 0 ? filename.slice(dotIdx) : '.pdf';
  const nameWithoutExt = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
  const parts = nameWithoutExt.split('_').map((p) => p.trim());

  if (parts.length >= 4 && parts[0] && parts[1] && parts[2] && parts.slice(3).join('_')) {
    const singleCategory = parts[1].toLowerCase().replace(/[^a-z0-9]/g, '');
    const twoPartCategory =
      parts.length >= 5 && parts[3] && parts.slice(4).join('_')
        ? `${parts[1]}_${parts[2]}`.toLowerCase().replace(/[^a-z0-9_]/g, '')
        : '';
    const mapped =
      (twoPartCategory ? CATEGORY_MAP[twoPartCategory] : undefined) || CATEGORY_MAP[singleCategory];
    if (mapped) {
      return { valid: true, categoryCode: mapped };
    }
  }

  const safeProj = (projectCode || 'PROJ').replace(/\s+/g, '');
  const sanitizedBase = nameWithoutExt.replace(/[^a-zA-Z0-9]/g, '') || 'Drawing';
  const suggestedRename = `${safeProj}_SITE_Main_${sanitizedBase}${ext}`;
  return {
    valid: false,
    categoryCode: '',
    suggestedRename,
    errorMessage: `Invalid filename "${filename}". Rename your file to ${FILENAME_FORMAT_HINT} (Example: ${getFilenameFormatExample(safeProj)}).`,
  };
}
