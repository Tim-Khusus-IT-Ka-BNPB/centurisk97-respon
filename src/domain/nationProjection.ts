// The nation's map: the whole country on a sheet of 2350 by 900, a degree 50 wide, from 94.5 east and 6.5
// north. The pictures of public/map, the shapes of db/reference/nation-shapes.json and every mark on the map share it.
export const NATION = { width: 2350, height: 900, degree: 50, west: 94.5, north: 6.5 } as const;

export const onNation = (lon: number, lat: number) => ({
  x: (lon - NATION.west) * NATION.degree,
  y: (NATION.north - lat) * NATION.degree,
});

// The two oceans' names, along these lines on the sheet: the words of the marks keep clear of them.
export const OCEANS = [
  {
    id: "south",
    line: [
      [98, 332],
      [172, 478],
      [290, 620],
      [480, 770],
    ],
  },
  {
    id: "north",
    line: [
      [1790, 232],
      [1960, 250],
      [2130, 270],
      [2330, 318],
    ],
  },
] as const;
