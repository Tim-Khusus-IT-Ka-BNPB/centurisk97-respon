// The numbers of upstream's files as a phone can dial them. The source has some broken, and somebody hurt who presses
// one reaches nobody, so a number that is certainly wrong is mended here, or left out where the right one cannot be told.

// Checked one by one against the numbering plan and the place itself: the name and the number the source gives, and the
// right number, or null. A landline keeps to the area of its code, so one of another area is another place's.
export const CHECKED: Readonly<Record<string, string | null>> = {
  // The code of the area is missing, or its first digit.
  "RS EMC Alam Sutera +6229779999": "+622129779999",
  "Polisi Sektor Kramat Jati +6287798145": "+622187798145",
  "RSI Sultan Agung Semarang +6246580019": "+62246580019",
  "Rumah Sakit Bethesda Lempuyangwangi +6274588002": "+62274588002",
  "PUSKESMAS Pembantu Wangkung +6271740830": "+62271740830",
  // A 0 or a 1 stands before the number of the place, where none can.
  "Polsek Watulimo +623550551110": "+62355551110",
  "RSUD Wangaya +623611222487": "+62361222487",
  "RS HERMINA JATINEGARA +622118191223": "+62218191223",
  "RS Hermina Jatinegara +622118191223": "+62218191223",
  "RS Islam Unisma +62210500016": null,
  // Too short, too long, or only filled in.
  "Rumah Sakit Firdaus +6221440011": null,
  "Puskesmas Pembantu Sindang Sari +6225183651475": null,
  "RSUD Bhakti Dharma Husada +62822745456": null,
  "Rumah Sakit Adi Husada Undaan Wetan +62822296600": null,
  "Puskesmas Tambora +62373000000": null,
  "Rumah Sakit Umum Khalishah Palimanan +628123456789": null,
  "Puskesmas Matanga +62812345678912": null,
  // The code is no area's, or that of an area the place does not stand in.
  "Rumah Sakit Mata Cicendo +622042317350": null,
  "Polsek Paringin +62605399955": null,
  "Puskesmas Tembilahan Kota +621711002018": null,
  "Polsek Palang +621814015080": null,
  "Puskesmas Rawat Inap Sidomulyo +62542733573": null,
  "RSUD Dr Muhammad Zein +6275221428": null,
  "Puskesmas KONI +6274421039": null,
  "RSUD Muara Beliti +62711519211": null,
  "Polres Kota Bengkulu +6276321176": null,
  "Rumah Sakit Permata Bunda +62617362777": null,
  "Bhayangkara +62911349768": null,
  "Puskesmas Ujungberung Indah +62233510047": null,
  "Rumah Sakit Cakra Husada Klaten +62342554780": null,
  "RST Dr. Soedjono +62287381101": null,
  "PUSKESMAS Grabag 01 +622753141114": null,
  "Rumah Sakit Mitra Keluarga Waru +62370673666": null,
  "Puskesmas Karangjati +62352661024": null,
  "Puskesmas Temayang +62343741118": null,
  "Rumah Sakit TNI-AD Singaraja +62361246358": null,
  "RSUD Larantuka +62370631280": null,
  "Promedika Hospital +62318550138": null,
  "Satuan Polisi Pamong Praja Balikpapan +624318804800": null,
  "Polsek Sebulu +62542661406": null,
  "Polsek Tompaso +62433176678": null,
  "Klinik Prima Husada +62254391688": null,
  "Polres Barru +62411371002": null,
  "PT VALE Hospital +62215249100": null,
  "Puskesmas Wamena Kota +62901321118": null,
};

// The country's code twice, with the 0 of the national number between them or not.
const TWICE = /^\+62620?(\d{8,})$/;

// The codes 0620 to 0629 are those of North Sumatra and the south of Aceh; anywhere else a second 62 is the country's.
const inArea062 = (lat: number, lon: number) => lat > 1 && lat < 4.5 && lon > 97 && lon < 100.5;

// A landline has ten digits at most after the country's code.
const LONGEST = "+62".length + 10;

export function facilityPhone(name: string, lat: number, lon: number, phone: string): string | null {
  const checked = CHECKED[`${name} ${phone}`];
  if (checked !== undefined) return checked;
  return inArea062(lat, lon) && phone.length <= LONGEST ? phone : phone.replace(TWICE, "+62$1");
}
