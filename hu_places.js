// Fast local index of major Hungarian cities, towns, Budapest districts & Balaton settlements
// Enables 0ms instant autocomplete and instant nearest-place naming on map click

window.HuPlaces = (() => {
  // Format: [name, county/subtitle, lat, lon]
  const PLACES = [
    ["Budapest", "Főváros", 47.4979, 19.0402],
    ["Budapest I. kerület (Budavár)", "Budapest", 47.4969, 19.0355],
    ["Budapest II. kerület", "Budapest", 47.5290, 19.0190],
    ["Budapest III. kerület (Óbuda)", "Budapest", 47.5416, 19.0450],
    ["Budapest IV. kerület (Újpest)", "Budapest", 47.5622, 19.0897],
    ["Budapest V. kerület (Belváros)", "Budapest", 47.4980, 19.0510],
    ["Budapest VI. kerület (Terézváros)", "Budapest", 47.5060, 19.0640],
    ["Budapest VII. kerület (Erzsébetváros)", "Budapest", 47.5005, 19.0705],
    ["Budapest VIII. kerület (Józsefváros)", "Budapest", 47.4900, 19.0810],
    ["Budapest IX. kerület (Ferencváros)", "Budapest", 47.4760, 19.0770],
    ["Budapest X. kerület (Kőbánya)", "Budapest", 47.4820, 19.1420],
    ["Budapest XI. kerület (Újbuda)", "Budapest", 47.4680, 19.0310],
    ["Budapest XII. kerület (Hegyvidék)", "Budapest", 47.4950, 19.0050],
    ["Budapest XIII. kerület (Angyalföld)", "Budapest", 47.5300, 19.0680],
    ["Budapest XIV. kerület (Zugló)", "Budapest", 47.5150, 19.1080],
    ["Budapest XV. kerület", "Budapest", 47.5610, 19.1260],
    ["Budapest XVI. kerület", "Budapest", 47.5180, 19.1800],
    ["Budapest XVII. kerület (Rákosmente)", "Budapest", 47.4800, 19.2560],
    ["Budapest XVIII. kerület", "Budapest", 47.4360, 19.1930],
    ["Budapest XIX. kerület (Kispest)", "Budapest", 47.4520, 19.1400],
    ["Budapest XX. kerület (Pesterzsébet)", "Budapest", 47.4330, 19.1100],
    ["Budapest XXI. kerület (Csepel)", "Budapest", 47.4200, 19.0700],
    ["Budapest XXII. kerület (Budafok)", "Budapest", 47.4240, 19.0260],
    ["Budapest XXIII. kerület (Soroksár)", "Budapest", 47.3960, 19.1160],
    // Megyeszékhelyek és nagyvárosok
    ["Debrecen", "Hajdú-Bihar vármegye", 47.5316, 21.6273],
    ["Szeged", "Csongrád-Csanád vármegye", 46.2530, 20.1414],
    ["Miskolc", "Borsod-Abaúj-Zemplén vármegye", 48.1035, 20.7784],
    ["Pécs", "Baranya vármegye", 46.0727, 18.2323],
    ["Győr", "Győr-Moson-Sopron vármegye", 47.6875, 17.6504],
    ["Nyíregyháza", "Szabolcs-Szatmár-Bereg vármegye", 47.9554, 21.7167],
    ["Kecskemét", "Bács-Kiskun vármegye", 46.8964, 19.6897],
    ["Székesfehérvár", "Fejér vármegye", 47.1860, 18.4221],
    ["Szombathely", "Vas vármegye", 47.2307, 16.6218],
    ["Szolnok", "Jász-Nagykun-Szolnok vármegye", 47.1621, 20.1825],
    ["Érd", "Pest vármegye", 47.3919, 18.9136],
    ["Tatabánya", "Komárom-Esztergom vármegye", 47.5692, 18.4048],
    ["Sopron", "Győr-Moson-Sopron vármegye", 47.6817, 16.5845],
    ["Kaposvár", "Somogy vármegye", 46.3594, 17.7968],
    ["Veszprém", "Veszprém vármegye", 47.0933, 17.9115],
    ["Békéscsaba", "Békés vármegye", 46.6736, 21.0877],
    ["Zalaegerszeg", "Zala vármegye", 46.8417, 16.8416],
    ["Eger", "Heves vármegye", 47.9025, 20.3772],
    ["Nagykanizsa", "Zala vármegye", 46.4535, 16.9910],
    ["Dunaújváros", "Fejér vármegye", 46.9619, 18.9355],
    ["Hódmezővásárhely", "Csongrád-Csanád vármegye", 46.4181, 20.3300],
    ["Salgótarján", "Nógrád vármegye", 48.0935, 19.7999],
    ["Szekszárd", "Tolna vármegye", 46.3474, 18.7062],
    // Pest agglomeráció és fontosabb városok
    ["Dunakeszi", "Pest vármegye", 47.6373, 19.1386],
    ["Szigetszentmiklós", "Pest vármegye", 47.3454, 19.0484],
    ["Gödöllő", "Pest vármegye", 47.5966, 19.3552],
    ["Vác", "Pest vármegye", 47.7759, 19.1361],
    ["Cegléd", "Pest vármegye", 47.1727, 19.7990],
    ["Budaörs", "Pest vármegye", 47.4607, 18.9585],
    ["Szentendre", "Pest vármegye", 47.6694, 19.0756],
    ["Vecsés", "Pest vármegye", 47.4106, 19.2722],
    ["Gyál", "Pest vármegye", 47.3818, 19.2153],
    ["Monor", "Pest vármegye", 47.3478, 19.4468],
    ["Dabas", "Pest vármegye", 47.1856, 19.3106],
    ["Nagykőrös", "Pest vármegye", 47.0342, 19.7786],
    ["Fót", "Pest vármegye", 47.6095, 19.1930],
    ["Göd", "Pest vármegye", 47.6908, 19.1342],
    ["Veresegyház", "Pest vármegye", 47.6552, 19.2869],
    ["Biatorbágy", "Pest vármegye", 47.4706, 18.8206],
    ["Törökbálint", "Pest vármegye", 47.4347, 18.9161],
    ["Pilisvörösvár", "Pest vármegye", 47.6197, 18.9108],
    ["Pomáz", "Pest vármegye", 47.6486, 19.0247],
    ["Szigethalom", "Pest vármegye", 47.3197, 19.0128],
    ["Halásztelek", "Pest vármegye", 47.3611, 18.9869],
    ["Gyömrő", "Pest vármegye", 47.4256, 19.3944],
    ["Pécel", "Pest vármegye", 47.4906, 19.3422],
    ["Maglód", "Pest vármegye", 47.4453, 19.3547],
    ["Üllő", "Pest vármegye", 47.3842, 19.3458],
    ["Budakeszi", "Pest vármegye", 47.5106, 18.9286],
    ["Ráckeve", "Pest vármegye", 47.1611, 18.9436],
    ["Abony", "Pest vármegye", 47.1892, 20.0056],
    ["Albertirsa", "Pest vármegye", 47.2439, 19.6169],
    ["Aszód", "Pest vármegye", 47.6514, 19.4753],
    // Balaton és környéke
    ["Siófok", "Somogy vármegye", 46.9041, 18.0580],
    ["Balatonfüred", "Veszprém vármegye", 46.9619, 17.8719],
    ["Balatonalmádi", "Veszprém vármegye", 47.0289, 18.0178],
    ["Keszthely", "Zala vármegye", 46.7655, 17.2479],
    ["Hévíz", "Zala vármegye", 46.7897, 17.1869],
    ["Tihany", "Veszprém vármegye", 46.9144, 17.8889],
    ["Balatonboglár", "Somogy vármegye", 46.7747, 17.6442],
    ["Balatonlelle", "Somogy vármegye", 46.7875, 17.6947],
    ["Fonyód", "Somogy vármegye", 46.7486, 17.5600],
    ["Zamárdi", "Somogy vármegye", 46.8850, 17.9478],
    ["Balatonföldvár", "Somogy vármegye", 46.8511, 17.8825],
    ["Balatonkenese", "Veszprém vármegye", 47.0336, 18.1061],
    ["Balatonfűzfő", "Veszprém vármegye", 47.0642, 18.0378],
    ["Badacsonytomaj", "Veszprém vármegye", 46.8033, 17.5150],
    ["Tapolca", "Veszprém vármegye", 46.8819, 17.4414],
    ["Marcali", "Somogy vármegye", 46.5836, 17.4119],
    // További magyar városok
    ["Baja", "Bács-Kiskun vármegye", 46.1811, 18.9550],
    ["Kiskunfélegyháza", "Bács-Kiskun vármegye", 46.7121, 19.8446],
    ["Kiskunhalas", "Bács-Kiskun vármegye", 46.4322, 19.4847],
    ["Kalocsa", "Bács-Kiskun vármegye", 46.5269, 18.9858],
    ["Kiskőrös", "Bács-Kiskun vármegye", 46.6203, 19.2856],
    ["Kiskunmajsa", "Bács-Kiskun vármegye", 46.4922, 19.7369],
    ["Esztergom", "Komárom-Esztergom vármegye", 47.7853, 18.7403],
    ["Tata", "Komárom-Esztergom vármegye", 47.6529, 18.3184],
    ["Komárom", "Komárom-Esztergom vármegye", 47.7432, 18.1191],
    ["Oroszlány", "Komárom-Esztergom vármegye", 47.4867, 18.3125],
    ["Dorog", "Komárom-Esztergom vármegye", 47.7178, 18.7322],
    ["Mosonmagyaróvár", "Győr-Moson-Sopron vármegye", 47.8679, 17.2699],
    ["Csorna", "Győr-Moson-Sopron vármegye", 47.6114, 17.2500],
    ["Kapuvár", "Győr-Moson-Sopron vármegye", 47.5933, 17.0289],
    ["Pápa", "Veszprém vármegye", 47.3300, 17.4674],
    ["Ajka", "Veszprém vármegye", 47.1019, 17.5589],
    ["Várpalota", "Veszprém vármegye", 47.1973, 18.1395],
    ["Zirc", "Veszprém vármegye", 47.2636, 17.8736],
    ["Mór", "Fejér vármegye", 47.3779, 18.2035],
    ["Bicske", "Fejér vármegye", 47.4906, 18.6361],
    ["Gárdony", "Fejér vármegye", 47.1981, 18.6094],
    ["Velence", "Fejér vármegye", 47.2414, 18.6500],
    ["Martonvásár", "Fejér vármegye", 47.3144, 18.7889],
    ["Sárbogárd", "Fejér vármegye", 46.8878, 18.6203],
    ["Paks", "Tolna vármegye", 46.6214, 18.8556],
    ["Dombóvár", "Tolna vármegye", 46.3767, 18.1375],
    ["Bonyhád", "Tolna vármegye", 46.2989, 18.5300],
    ["Tolna", "Tolna vármegye", 46.4256, 18.7819],
    ["Mohács", "Baranya vármegye", 45.9928, 18.6836],
    ["Komló", "Baranya vármegye", 46.1928, 18.2614],
    ["Szigetvár", "Baranya vármegye", 46.0486, 17.7989],
    ["Siklós", "Baranya vármegye", 45.8550, 18.2975],
    ["Harkány", "Baranya vármegye", 45.8506, 18.2392],
    ["Nagyatád", "Somogy vármegye", 46.2292, 17.3597],
    ["Barcs", "Somogy vármegye", 45.9600, 17.4594],
    ["Sárvár", "Vas vármegye", 47.2540, 16.9353],
    ["Kőszeg", "Vas vármegye", 47.3892, 16.5410],
    ["Körmend", "Vas vármegye", 47.0111, 16.6056],
    ["Celldömölk", "Vas vármegye", 47.2572, 17.1517],
    ["Szentgotthárd", "Vas vármegye", 46.9525, 16.2736],
    ["Lenti", "Zala vármegye", 46.6242, 16.5386],
    ["Gyöngyös", "Heves vármegye", 47.7826, 19.9280],
    ["Hatvan", "Heves vármegye", 47.6664, 19.6833],
    ["Heves", "Heves vármegye", 47.5986, 20.2856],
    ["Füzesabony", "Heves vármegye", 47.7522, 20.4106],
    ["Balassagyarmat", "Nógrád vármegye", 48.0731, 19.2961],
    ["Pásztó", "Nógrád vármegye", 47.9203, 19.6983],
    ["Bátonyterenye", "Nógrád vármegye", 47.9886, 19.8303],
    ["Ózd", "Borsod-Abaúj-Zemplén vármegye", 48.2192, 20.2869],
    ["Kazincbarcika", "Borsod-Abaúj-Zemplén vármegye", 48.2500, 20.6250],
    ["Tiszaújváros", "Borsod-Abaúj-Zemplén vármegye", 47.9333, 21.0500],
    ["Sátoraljaújhely", "Borsod-Abaúj-Zemplén vármegye", 48.3950, 21.6589],
    ["Sárospatak", "Borsod-Abaúj-Zemplén vármegye", 48.3208, 21.5664],
    ["Mezőkövesd", "Borsod-Abaúj-Zemplén vármegye", 47.8108, 20.5681],
    ["Tokaj", "Borsod-Abaúj-Zemplén vármegye", 48.1244, 21.4100],
    ["Hajdúböszörmény", "Hajdú-Bihar vármegye", 47.6725, 21.5097],
    ["Hajdúszoboszló", "Hajdú-Bihar vármegye", 47.4450, 21.3917],
    ["Balmazújváros", "Hajdú-Bihar vármegye", 47.6147, 21.3450],
    ["Hajdúnánás", "Hajdú-Bihar vármegye", 47.8453, 21.4281],
    ["Berettyóújfalu", "Hajdú-Bihar vármegye", 47.2200, 21.5450],
    ["Püspökladány", "Hajdú-Bihar vármegye", 47.3197, 21.1167],
    ["Mátészalka", "Szabolcs-Szatmár-Bereg vármegye", 47.9553, 22.3236],
    ["Kisvárda", "Szabolcs-Szatmár-Bereg vármegye", 48.2225, 22.0811],
    ["Újfehértó", "Szabolcs-Szatmár-Bereg vármegye", 47.8000, 21.6833],
    ["Nyírbátor", "Szabolcs-Szatmár-Bereg vármegye", 47.8361, 22.1306],
    ["Tiszavasvári", "Szabolcs-Szatmár-Bereg vármegye", 47.9636, 21.3647],
    ["Jászberény", "Jász-Nagykun-Szolnok vármegye", 47.5000, 19.9167],
    ["Törökszentmiklós", "Jász-Nagykun-Szolnok vármegye", 47.1819, 20.4136],
    ["Karcag", "Jász-Nagykun-Szolnok vármegye", 47.3167, 20.9333],
    ["Mezőtúr", "Jász-Nagykun-Szolnok vármegye", 47.0022, 20.6194],
    ["Tiszafüred", "Jász-Nagykun-Szolnok vármegye", 47.6169, 20.7536],
    ["Kisújszállás", "Jász-Nagykun-Szolnok vármegye", 47.2167, 20.7667],
    ["Gyula", "Békés vármegye", 46.6472, 21.2789],
    ["Orosháza", "Békés vármegye", 46.5667, 20.6667],
    ["Békés", "Békés vármegye", 46.7700, 21.1250],
    ["Szarvas", "Békés vármegye", 46.8667, 20.5500],
    ["Gyomaendrőd", "Békés vármegye", 46.9353, 20.8225],
    ["Szentes", "Csongrád-Csanád vármegye", 46.6522, 20.2569],
    ["Makó", "Csongrád-Csanád vármegye", 46.2167, 20.4833],
    ["Csongrád", "Csongrád-Csanád vármegye", 46.7111, 20.1403],
  ];

  function normalize(str) {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();
  }

  const INDEX = PLACES.map(([name, county, lat, lon]) => ({
    title: name,
    subtitle: county,
    display_name: `${name} (${county})`,
    short_name: name,
    lat,
    lon,
    _norm: normalize(name),
    _local: true,
  }));

  function searchLocal(query, limit = 6) {
    const q = normalize(query);
    if (!q) return [];
    const starts = [];
    const contains = [];
    for (const item of INDEX) {
      if (item._norm.startsWith(q)) {
        starts.push(item);
      } else if (item._norm.includes(q)) {
        contains.push(item);
      }
      if (starts.length >= limit) break;
    }
    return starts.concat(contains).slice(0, limit);
  }

  function nearestPlace(lat, lon) {
    let best = null;
    let bestD = Infinity;
    for (const item of INDEX) {
      const dLat = item.lat - lat;
      const dLon = (item.lon - lon) * 0.68;
      const d2 = dLat * dLat + dLon * dLon;
      if (d2 < bestD) {
        bestD = d2;
        best = item;
      }
    }
    if (!best) return "";
    // Rough km
    const km = Math.sqrt(bestD) * 111;
    if (km < 8) return best.short_name;
    if (km < 25) return `${best.short_name} környéke`;
    return "";
  }

  return { searchLocal, nearestPlace, normalize };
})();
