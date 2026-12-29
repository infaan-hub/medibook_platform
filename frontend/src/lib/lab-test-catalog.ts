export type LabTestCatalogItem = { name: string; unit: string; reference_min: number | null; reference_max: number | null; group: string };

export const LAB_TEST_CATALOG: LabTestCatalogItem[] = [
  { group: "Vitals Panel", name: "Systolic (mmHg)", unit: "mmHg", reference_min: 90, reference_max: 120 },
  { group: "Vitals Panel", name: "Diastolic (mmHg)", unit: "mmHg", reference_min: 60, reference_max: 80 },
  { group: "Vitals Panel", name: "Pulse (bpm)", unit: "bpm", reference_min: 60, reference_max: 100 },
  { group: "Vitals Panel", name: "Temperature (°C)", unit: "°C", reference_min: 36.1, reference_max: 37.2 },
  { group: "Vitals Panel", name: "SpO₂ (%)", unit: "%", reference_min: 95, reference_max: 100 },
  { group: "Vitals Panel", name: "Glucose (mg/dL)", unit: "mg/dL", reference_min: 70, reference_max: 140 },
  { group: "Vitals Panel", name: "Weight (kg)", unit: "kg", reference_min: null, reference_max: null },
  { group: "Vitals Panel", name: "Height (cm)", unit: "cm", reference_min: null, reference_max: null },
  { group: "Hematology", name: "Complete Blood Count (CBC)", unit: "", reference_min: null, reference_max: null },
  { group: "Hematology", name: "White Blood Cell Count (WBC)", unit: "10^3/uL", reference_min: 4.0, reference_max: 11.0 },
  { group: "Hematology", name: "Platelet Count", unit: "10^3/uL", reference_min: 150, reference_max: 450 },
  { group: "Biochemistry", name: "HbA1c", unit: "%", reference_min: 4.0, reference_max: 5.6 },
  { group: "Biochemistry", name: "Lipid Profile (Total Cholesterol)", unit: "mg/dL", reference_min: 0, reference_max: 200 },
  { group: "Biochemistry", name: "Liver Function Test (ALT/SGPT)", unit: "U/L", reference_min: 7, reference_max: 56 },
  { group: "Biochemistry", name: "Kidney Function Test (Urea/BUN)", unit: "mg/dL", reference_min: 7, reference_max: 20 },
  { group: "Microbiology", name: "Urinalysis", unit: "", reference_min: null, reference_max: null },
  { group: "Microbiology", name: "Urine Culture", unit: "", reference_min: null, reference_max: null },
  { group: "Microbiology", name: "Malaria Rapid Diagnostic Test (mRDT)", unit: "", reference_min: null, reference_max: null },
  { group: "Serology", name: "HIV Rapid Test", unit: "", reference_min: null, reference_max: null },
  { group: "Serology", name: "Hepatitis B Surface Antigen (HBsAg)", unit: "", reference_min: null, reference_max: null },
  { group: "Serology", name: "Pregnancy Test (hCG)", unit: "", reference_min: null, reference_max: null },
  { group: "Imaging/Lab", name: "Stool Analysis", unit: "", reference_min: null, reference_max: null },
  { group: "Imaging/Lab", name: "Thyroid Stimulating Hormone (TSH)", unit: "mIU/L", reference_min: 0.4, reference_max: 4.0 },
];

export const VITALS_PANEL_TESTS = LAB_TEST_CATALOG.filter((t) => t.group === "Vitals Panel").map((t) => t.name);

export const labTariffCode = (name: string) => "lab:" + name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").slice(0, 76);
