export const catalog = [
  { title: "Most Followed", filter: "/manga?order[followedCount]=desc" },
  { title: "Top Rated", filter: "/manga?order[rating]=desc" },
  {
    title: "Latest Updates",
    filter: "/manga?order[latestUploadedChapter]=desc",
  },
  { title: "Recently Added", filter: "/manga?order[createdAt]=desc" },
  {
    title: "Ongoing Series",
    filter: "/manga?status[]=ongoing&order[followedCount]=desc",
  },
  {
    title: "Completed Series",
    filter: "/manga?status[]=completed&order[rating]=desc",
  },
  {
    title: "Manga (JP)",
    filter: "/manga?originalLanguage[]=ja&order[followedCount]=desc",
  },
  {
    title: "Manhwa (KR)",
    filter: "/manga?originalLanguage[]=ko&order[followedCount]=desc",
  },
  {
    title: "Manhua (ZH)",
    filter:
      "/manga?originalLanguage[]=zh&originalLanguage[]=zh-hk&order[followedCount]=desc",
  },
];

// Exact genre tag UUIDs from https://api.mangadex.org/manga/tag
export const genres = [
  {
    title: "Action",
    filter:
      "/manga?includedTags[]=391b0423-d847-456f-aff0-8b0cfc03066b&order[followedCount]=desc",
  },
  {
    title: "Adventure",
    filter:
      "/manga?includedTags[]=87cc87cd-a395-47af-b27a-93258283bbc6&order[followedCount]=desc",
  },
  {
    title: "Comedy",
    filter:
      "/manga?includedTags[]=4d32cc48-9f00-4cca-9b5a-a839f0764984&order[followedCount]=desc",
  },
  {
    title: "Drama",
    filter:
      "/manga?includedTags[]=b9af3a63-f058-46de-a9a0-e0c13906197a&order[followedCount]=desc",
  },
  {
    title: "Fantasy",
    filter:
      "/manga?includedTags[]=cdc58593-87dd-415e-bbc0-2ec27bf404cc&order[followedCount]=desc",
  },
  {
    title: "Horror",
    filter:
      "/manga?includedTags[]=cdad7e68-1419-41dd-bdce-27753074a640&order[followedCount]=desc",
  },
  {
    title: "Isekai",
    filter:
      "/manga?includedTags[]=ace04997-f6bd-436e-b261-779182193d3d&order[followedCount]=desc",
  },
  {
    title: "Historical",
    filter:
      "/manga?includedTags[]=33771934-028e-4cb3-8744-691e866a923e&order[followedCount]=desc",
  },
  {
    title: "Romance",
    filter:
      "/manga?includedTags[]=423e2eae-a7a2-4a8b-ac03-a8351462d71d&order[followedCount]=desc",
  },
  {
    title: "Sci-Fi",
    filter:
      "/manga?includedTags[]=256c8bd9-4904-4360-bf4f-508a76d67183&order[followedCount]=desc",
  },
  {
    title: "Mystery",
    filter:
      "/manga?includedTags[]=ee968100-4191-4968-93d3-f82d72be7e46&order[followedCount]=desc",
  },
  {
    title: "Psychological",
    filter:
      "/manga?includedTags[]=3b60b75c-a2d7-4860-ab56-05f391bb889c&order[followedCount]=desc",
  },
  {
    title: "Thriller",
    filter:
      "/manga?includedTags[]=07251805-a27e-4d59-b488-f0bfbec15168&order[followedCount]=desc",
  },
  {
    title: "Slice of Life",
    filter:
      "/manga?includedTags[]=e5301a23-ebd9-49dd-a0cb-2add944c7fe9&order[followedCount]=desc",
  },
  {
    title: "Sports",
    filter:
      "/manga?includedTags[]=69964a64-2f90-4d33-beeb-f3ed2875eb4c&order[followedCount]=desc",
  },
  {
    title: "Mecha",
    filter:
      "/manga?includedTags[]=50880a9d-5440-4732-9afb-8f457127e836&order[followedCount]=desc",
  },
  {
    title: "Superhero",
    filter:
      "/manga?includedTags[]=7064a261-a137-4d3a-8848-2d385de3a99c&order[followedCount]=desc",
  },
  {
    title: "Crime",
    filter:
      "/manga?includedTags[]=5ca48985-9a9d-4bd8-be29-80dc0303db72&order[followedCount]=desc",
  },
  {
    title: "Philosophical",
    filter:
      "/manga?includedTags[]=b1e97889-25b4-4258-b28b-cd7f4d28ea9b&order[followedCount]=desc",
  },
  {
    title: "Tragedy",
    filter:
      "/manga?includedTags[]=f8f62932-27da-4fe4-8ee1-6779a8c5edba&order[followedCount]=desc",
  },
  {
    title: "Wuxia",
    filter:
      "/manga?includedTags[]=acc803a4-c95a-4c22-86fc-eb6b582d82a2&order[followedCount]=desc",
  },
  {
    title: "Medical",
    filter:
      "/manga?includedTags[]=c8cbe35b-1b2b-4a3f-9c37-db84c4514856&order[followedCount]=desc",
  },
];
