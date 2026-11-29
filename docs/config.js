// Site settings. Each collection is one Hugging Face dataset plus an index built by
// scripts/build_dataset.py. To add a collection, add an entry here and its index file.
window.SITE_CONFIG = {
  title: "Goa Open Documents",
  intro:
    "Public records from Goa's government bodies, collected so anyone can browse, search, read " +
    "and download them. Each document has the original PDF and a machine-read text version.",
  repo: "https://github.com/ourgoaindata/open-docs",
  collections: [
    {
      id: "gczma-minutes",
      title: "GCZMA minutes",
      body: "Goa Coastal Zone Management Authority",
      intro:
        "Minutes of meetings of the Goa Coastal Zone Management Authority (GCZMA), which decides " +
        "on construction, repairs, regularisation and complaints in Goa's Coastal Regulation Zone. " +
        "Open a year to browse, or search across every meeting.",
      // Short label before a document's number, e.g. "MoM 112".
      numberLabel: "MoM",
      // Hugging Face dataset that holds the files.
      dataset: "ourgoaindata/gczma-minutes",
      // Where file paths in the index are fetched from. Defaults to the dataset's resolve URL.
      // For local testing, point it at a folder: fileBase: "local-data/gczma-minutes/"
      fileBase: null,
      index: "data/gczma-minutes.json",
      // Dataset config with one row per page, used for full-text search.
      pagesConfig: "pages",
      source: { label: "GCZMA website (latest minutes)", url: "https://czma.goa.gov.in/MOM/mom_details.aspx" },
    },
  ],
};
