export const catalog = [
  { title: "Trending", filter: "/api/anime/browse?sort=trending" },
  {
    title: "Latest Updates",
    filter: "/api/anime/catalog?sort=newest&avail=sourced",
  },
  {
    title: "Currently Airing",
    filter: "/api/anime/catalog?sort=newest&status=RELEASING&avail=sourced",
  },
  { title: "Top Rated", filter: "/api/anime/browse?sort=score" },
  { title: "Popular All Time", filter: "/api/anime/browse?sort=popularity" },
  { title: "Anime Movies", filter: "/api/anime/browse?format=MOVIE&sort=trending" },
  { title: "TV Series", filter: "/api/anime/browse?format=TV&sort=trending" },
  {
    title: "2026 Releases",
    filter: "/api/anime/catalog?sort=newest&year=2026&avail=sourced",
  },
];

export const genres = [
  { title: "Action", filter: "/api/anime/browse?genre=Action&sort=trending" },
  {
    title: "Adventure",
    filter: "/api/anime/browse?genre=Adventure&sort=trending",
  },
  { title: "Comedy", filter: "/api/anime/browse?genre=Comedy&sort=trending" },
  { title: "Drama", filter: "/api/anime/browse?genre=Drama&sort=trending" },
  { title: "Fantasy", filter: "/api/anime/browse?genre=Fantasy&sort=trending" },
  { title: "Horror", filter: "/api/anime/browse?genre=Horror&sort=trending" },
  { title: "Mecha", filter: "/api/anime/browse?genre=Mecha&sort=trending" },
  { title: "Mystery", filter: "/api/anime/browse?genre=Mystery&sort=trending" },
  {
    title: "Psychological",
    filter: "/api/anime/browse?genre=Psychological&sort=trending",
  },
  { title: "Romance", filter: "/api/anime/browse?genre=Romance&sort=trending" },
  { title: "Sci-Fi", filter: "/api/anime/browse?genre=Sci-Fi&sort=trending" },
  {
    title: "Slice of Life",
    filter: "/api/anime/browse?genre=Slice%20of%20Life&sort=trending",
  },
  { title: "Sports", filter: "/api/anime/browse?genre=Sports&sort=trending" },
  {
    title: "Supernatural",
    filter: "/api/anime/browse?genre=Supernatural&sort=trending",
  },
  {
    title: "Thriller",
    filter: "/api/anime/browse?genre=Thriller&sort=trending",
  },
];
