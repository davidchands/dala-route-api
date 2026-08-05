// Dummy daladala route data for Dar es Salaam.
// Each entry is one direct leg: from -> to, at a given fare (TZS), on a given line.
// This is hand-written test data, not real fares -- swap for real crowdsourced data later.

module.exports = [
  // Bunju corridor
  { from: "Bunju", to: "Mwenge", fare: 800, line: "Bunju - Mwenge" },
  { from: "Mwenge", to: "Bunju", fare: 800, line: "Bunju - Mwenge" },
  { from: "Bunju", to: "Mawasiliano", fare: 1000, line: "Bunju - Mawasiliano" },
  { from: "Mawasiliano", to: "Bunju", fare: 1000, line: "Bunju - Mawasiliano" },
  { from: "Bunju", to: "Makumbusho", fare: 700, line: "Bunju - Makumbusho" },
  { from: "Makumbusho", to: "Bunju", fare: 700, line: "Bunju - Makumbusho" },
  { from: "Bunju", to: "Tegeta", fare: 400, line: "Bunju - Tegeta" },
  { from: "Tegeta", to: "Bunju", fare: 400, line: "Bunju - Tegeta" },

  // Mwenge corridor
  { from: "Mwenge", to: "Mawasiliano", fare: 600, line: "Mwenge - Mawasiliano" },
  { from: "Mawasiliano", to: "Mwenge", fare: 600, line: "Mwenge - Mawasiliano" },
  { from: "Mwenge", to: "Kimara", fare: 500, line: "Mwenge - Kimara" },
  { from: "Kimara", to: "Mwenge", fare: 500, line: "Mwenge - Kimara" },
  { from: "Mwenge", to: "Sinza", fare: 400, line: "Mwenge - Sinza" },
  { from: "Sinza", to: "Mwenge", fare: 400, line: "Mwenge - Sinza" },
  { from: "Mwenge", to: "Ubungo", fare: 500, line: "Mwenge - Ubungo" },
  { from: "Ubungo", to: "Mwenge", fare: 500, line: "Mwenge - Ubungo" },

  // Tegeta corridor
  { from: "Tegeta", to: "Mwenge", fare: 700, line: "Tegeta - Mwenge" },
  { from: "Mwenge", to: "Tegeta", fare: 700, line: "Tegeta - Mwenge" },
  { from: "Tegeta", to: "Mawasiliano", fare: 1200, line: "Tegeta - Mawasiliano" },
  { from: "Mawasiliano", to: "Tegeta", fare: 1200, line: "Tegeta - Mawasiliano" },

  // Makumbusho corridor
  { from: "Makumbusho", to: "Mwenge", fare: 300, line: "Makumbusho - Mwenge" },
  { from: "Mwenge", to: "Makumbusho", fare: 300, line: "Makumbusho - Mwenge" },
  { from: "Makumbusho", to: "Kigogo", fare: 400, line: "Makumbusho - Kigogo" },
  { from: "Kigogo", to: "Makumbusho", fare: 400, line: "Makumbusho - Kigogo" },
  { from: "Makumbusho", to: "Posta", fare: 700, line: "Makumbusho - Posta" },
  { from: "Posta", to: "Makumbusho", fare: 700, line: "Makumbusho - Posta" },

  // Kigogo / Magomeni corridor
  { from: "Kigogo", to: "Magomeni", fare: 300, line: "Kigogo - Magomeni" },
  { from: "Magomeni", to: "Kigogo", fare: 300, line: "Kigogo - Magomeni" },
  { from: "Magomeni", to: "Mawasiliano", fare: 400, line: "Magomeni - Mawasiliano" },
  { from: "Mawasiliano", to: "Magomeni", fare: 400, line: "Magomeni - Mawasiliano" },
  { from: "Magomeni", to: "Posta", fare: 500, line: "Magomeni - Posta" },
  { from: "Posta", to: "Magomeni", fare: 500, line: "Magomeni - Posta" },

  // Kimara / Ubungo corridor
  { from: "Kimara", to: "Ubungo", fare: 400, line: "Kimara - Ubungo" },
  { from: "Ubungo", to: "Kimara", fare: 400, line: "Kimara - Ubungo" },
  { from: "Ubungo", to: "Manzese", fare: 300, line: "Ubungo - Manzese" },
  { from: "Manzese", to: "Ubungo", fare: 300, line: "Ubungo - Manzese" },
  { from: "Ubungo", to: "Mawasiliano", fare: 900, line: "Ubungo - Mawasiliano" },
  { from: "Mawasiliano", to: "Ubungo", fare: 900, line: "Ubungo - Mawasiliano" },

  // Manzese / Sinza corridor
  { from: "Manzese", to: "Sinza", fare: 300, line: "Manzese - Sinza" },
  { from: "Sinza", to: "Manzese", fare: 300, line: "Manzese - Sinza" },
  { from: "Manzese", to: "Magomeni", fare: 300, line: "Manzese - Magomeni" },
  { from: "Magomeni", to: "Manzese", fare: 300, line: "Manzese - Magomeni" },

  // Posta / Kariakoo / Mawasiliano core
  { from: "Posta", to: "Kariakoo", fare: 300, line: "Posta - Kariakoo" },
  { from: "Kariakoo", to: "Posta", fare: 300, line: "Posta - Kariakoo" },
  { from: "Posta", to: "Mawasiliano", fare: 300, line: "Posta - Mawasiliano" },
  { from: "Mawasiliano", to: "Posta", fare: 300, line: "Posta - Mawasiliano" },
  { from: "Kariakoo", to: "Mawasiliano", fare: 400, line: "Kariakoo - Mawasiliano" },
  { from: "Mawasiliano", to: "Kariakoo", fare: 400, line: "Kariakoo - Mawasiliano" },

  // Tabata / Buguruni (east side, mostly disconnected from the west corridors on purpose,
  // to exercise the "no route found" case)
  { from: "Tabata", to: "Buguruni", fare: 400, line: "Tabata - Buguruni" },
  { from: "Buguruni", to: "Tabata", fare: 400, line: "Tabata - Buguruni" },
  { from: "Buguruni", to: "Kariakoo", fare: 500, line: "Buguruni - Kariakoo" },
  { from: "Kariakoo", to: "Buguruni", fare: 500, line: "Buguruni - Kariakoo" },

  // Mbezi (far north, one thin connection in)
  { from: "Mbezi", to: "Tegeta", fare: 500, line: "Mbezi - Tegeta" },
  { from: "Tegeta", to: "Mbezi", fare: 500, line: "Mbezi - Tegeta" },
];
