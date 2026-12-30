export const catalog = [
  { title: "Most Popular", filter: "/api/search?sortBy=popular&sortOrder=desc" },
  { title: "Top Rated", filter: "/api/search?sortBy=rating&sortOrder=desc" },
  { title: "Latest Updates", filter: "/api/search?sortBy=latest&sortOrder=desc" },
  { title: "Recently Added", filter: "/api/search?sortBy=newest&sortOrder=desc" },
  {
    title: "Hindi Chapters",
    filter: "/api/search?lang=hi&sortBy=latest&sortOrder=desc",
  },
  {
    title: "Ongoing Series",
    filter: "/api/search?status=Ongoing&sortBy=popular&sortOrder=desc",
  },
  {
    title: "Completed Series",
    filter: "/api/search?status=Completed&sortBy=rating&sortOrder=desc",
  },
  {
    title: "Manga (JP)",
    filter: "/api/search?origin=JP&sortBy=popular&sortOrder=desc",
  },
  {
    title: "Manhwa (KR)",
    filter: "/api/search?origin=KR&sortBy=popular&sortOrder=desc",
  },
  {
    title: "Manhua (CN)",
    filter: "/api/search?origin=CN&sortBy=popular&sortOrder=desc",
  },
  {
    title: "Webtoon / Long Strip",
    filter: "/api/search?format=longstrip&sortBy=popular&sortOrder=desc",
  },
];

export const genres = [
  { title: "Action", filter: "/api/search?genre=Action&sortBy=popular" },
  { title: "Adventure", filter: "/api/search?genre=Adventure&sortBy=popular" },
  { title: "Comedy", filter: "/api/search?genre=Comedy&sortBy=popular" },
  { title: "Drama", filter: "/api/search?genre=Drama&sortBy=popular" },
  { title: "Fantasy", filter: "/api/search?genre=Fantasy&sortBy=popular" },
  { title: "Horror", filter: "/api/search?genre=Horror&sortBy=popular" },
  { title: "Isekai", filter: "/api/search?genre=Isekai&sortBy=popular" },
  {
    title: "Martial Arts",
    filter: "/api/search?genre=Martial%20Arts&sortBy=popular",
  },
  { title: "Mystery", filter: "/api/search?genre=Mystery&sortBy=popular" },
  {
    title: "Psychological",
    filter: "/api/search?genre=Psychological&sortBy=popular",
  },
  { title: "Romance", filter: "/api/search?genre=Romance&sortBy=popular" },
  { title: "Sci-Fi", filter: "/api/search?genre=Sci-Fi&sortBy=popular" },
  {
    title: "Slice of Life",
    filter: "/api/search?genre=Slice%20of%20Life&sortBy=popular",
  },
  { title: "Sports", filter: "/api/search?genre=Sports&sortBy=popular" },
  {
    title: "Supernatural",
    filter: "/api/search?genre=Supernatural&sortBy=popular",
  },
  { title: "Thriller", filter: "/api/search?genre=Thriller&sortBy=popular" },
  { title: "Historical", filter: "/api/search?genre=Historical&sortBy=popular" },
  { title: "Mecha", filter: "/api/search?genre=Mecha&sortBy=popular" },
  { title: "Medical", filter: "/api/search?genre=Medical&sortBy=popular" },
  { title: "Tragedy", filter: "/api/search?genre=Tragedy&sortBy=popular" },
];
