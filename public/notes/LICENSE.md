# License of the files in this folder

The JSON files in `public/notes/` are derived from the
[Fragrantica Perfumes](https://www.kaggle.com/datasets/ledecanteur/fragrantica-perfumes) dataset on Kaggle by Le Decanteur, which is licensed under
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).

Changes made: perfumes with fewer than 20 votes or no voted notes were removed; only the
columns needed for note search were kept; rows were grouped by note and by note family and
capped at 300 per note file and 1000 per family file. Built by `scripts/build-notes.ts`.

The application code of this repository is under the MIT license (see `/LICENSE`). These data
files are not: they are under **CC BY-NC-SA 4.0** (attribution, non-commercial, share-alike).
