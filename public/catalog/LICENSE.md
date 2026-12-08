# License of the files in this folder

`catalog-*.json` combines two sources:

- the [Parfumo dataset](https://raw.githubusercontent.com/rfordatascience/tidytuesday/main/data/2024/2024-12-10/parfumo_data_clean.csv) published by TidyTuesday (2024-12-10), and
- the [Fragrantica Perfumes](https://www.kaggle.com/datasets/ledecanteur/fragrantica-perfumes) dataset on Kaggle by Le Decanteur, licensed under
  [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/): the Fragrantica ids
  (`fid`) and every entry marked as Fragrantica-only (`src` = 1).

`table-core-*.json`, `table-composition-*.json` and `longtail-*.json` are derived from the Fragrantica
dataset only. The long tail holds the dataset's perfumes that the table leaves out.

Because they contain CC BY-NC-SA 4.0 data, **these data files are under CC BY-NC-SA 4.0**
(attribution, non-commercial, share-alike). Changes made: perfumes with fewer than
20 votes (table) or 100 votes (Fragrantica-only catalog entries) or no
voted notes were removed from the table (the long tail keeps them, minus non-perfume products, with
notes as names only); fields were selected, re-encoded as integers and dictionaries,
rounded (shares and accord strengths to steps of 5), and Fragrantica accords and note names were
mapped to the catalog's names for catalog entries and the long tail (docs/accord-mapping.md,
docs/note-mapping.md); supplier companies were dropped from the long tail's perfumers. Built by
`scripts/build-catalog.ts`.

The application code of this repository is under the MIT license (see `/LICENSE`). These data
files are not.
