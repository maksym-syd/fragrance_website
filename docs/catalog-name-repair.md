# Catalog name repair: restored leading numbers

Generated when the catalog was rebuilt (`npm run build-catalog`). Source: the TidyTuesday Parfumo CSV of 2024-12-10.

## What went wrong

The upstream CSV moved every leading number out of `Name` and into its `Number` column: `24` + `", Faubourg"`, `1` + `"Million"`, `9` + `":00 PM Friday Night"`. Sometimes it kept only part of the number (`11.` for "11.2 Spicematic"). Our cleaning never stripped digits. It just never read `Number`.

## The fix (`repairName` in `scripts/lib/parfumo.ts`)

A name is only changed when the CSV has a `Number` for the row, and one of these holds:

- the Parfumo URL slug starts with exactly that number (`.../Hermes/24_Faubourg`), checked against the digits of the repaired name ("9:00" is "900"), or
- the slug has no number but the name is visibly cut off (it starts with `,` `:` `°` `'s` or an ordinal ending like "th Avenue").

The rest of the name keeps the CSV's casing and accents. `NAME_OVERRIDES` handles the cases the slug can't settle (Loewe 001, Chanel 1932 / 28 La Pausa / 31 Rue Cambon, Cerruti 1881 Acqua Forte, Le Galion 222, Roja 51, Demeter 01-01-00®, Guerlain 1828-2018, BPAL 13). Each repaired entry keeps its old name as a lookup alias (`alias` in the catalog file), so bottles already saved under the old name still match.

## Changed catalog entries (940)

An entry is listed once per year/concentration, so the same rename can appear more than once. Before, 54 of these were merged as duplicates because they shared a cut-off name (e.g. 100BON "1.05" and "6.05 Bois & Poudre"). That is why the catalog grew from 42,338 to 42,392 entries.

Worth a second look: Gritti "19 68" (the slug `19-68` can't tell a space from a hyphen), Possets "3 1/2 Horsemen…", Comme des Garçons "8 88", and Clive Christian "20: Iconic Feminine 20: …".

| House | Before | After | Year |
|---|---|---|---|
| 100BON | Bois & Poudre | 1.05 Bois & Poudre | 2009 |
| 100BON | Iris d'Eau | 1.07 Iris d'Eau | 2002 |
| 100BON | Ambre Sensuel | 1.12 Ambre Sensuel | 1994 |
| 100BON | Eau Boisée Orientale | 3.01 Eau Boisée Orientale | 2008 |
| 100BON | Bois & Poudre | 6.05 Bois & Poudre | 2008 |
| 100BON | Iris d'Eau | 6.07 Iris d'Eau | 2009 |
| 100BON | Shell Beach | 6.08 Shell Beach |  |
| 100BON | Ambre Sensuel | 6.12 Ambre Sensuel | 2009 |
| 10th Avenue Karl Antony | th Avenue Diamond pour Femme | 10th Avenue Diamond pour Femme |  |
| 10th Avenue Karl Antony | th Avenue for Men | 10th Avenue for Men |  |
| 10th Avenue Karl Antony | th Avenue Light Pink | 10th Avenue Light Pink | 2008 |
| 10th Avenue Karl Antony | th Avenue Natural | 10th Avenue Natural | 2002 |
| 10th Avenue Karl Antony | th Avenue Nice Blue | 10th Avenue Nice Blue | 2007 |
| 10th Avenue Karl Antony | th Avenue Nice Red | 10th Avenue Nice Red | 2015 |
| 10th Avenue Karl Antony | th Avenue Oceana Blue | 10th Avenue Oceana Blue | 1998 |
| 10th Avenue Karl Antony | th Avenue Oceana White | 10th Avenue Oceana White |  |
| 10th Avenue Karl Antony | th Avenue Paris | 10th Avenue Paris |  |
| 10th Avenue Karl Antony | th Avenue Red | 10th Avenue Red |  |
| 10th Avenue Karl Antony | th Avenue Sea | 10th Avenue Sea | 2004 |
| 10th Avenue Karl Antony | th Avenue Sport pour Femme | 10th Avenue Sport pour Femme | 1998 |
| 10th Avenue Karl Antony | th Avenue Sport pour Homme | 10th Avenue Sport pour Homme | 2008 |
| 4711 | x Hanna Artist Edition 2023 | 4711 x Hanna Artist Edition 2023 | 2007 |
| Abercrombie & Fitch | Abercrombie & Fitch | 1892 | 1942 |
| Abercrombie & Fitch | Abercrombie & Fitch | 8 |  |
| Abercrombie & Fitch | Fleur de Rouge | 8 Fleur de Rouge | 2015 |
| Abercrombie & Fitch | Simply Sparkling | 8 Simply Sparkling | 2015 |
| Abercrombie & Fitch | Spring Accord | 8 Spring Accord |  |
| Abercrombie & Fitch | Wild Fields | 8 Wild Fields | 2016 |
| Acca Kappa | Acca Kappa | 1869 | 2005 |
| Acca Kappa | Acca Kappa | 1869 |  |
| Acidica Perfumes | Jewels Tea | 8 Jewels Tea | 2003 |
| Acidica Perfumes | Acidica Perfumes | 911 |  |
| Aedes de Venustas | a Orchard | 16a Orchard |  |
| Afnan Perfumes | am | 9am | 2015 |
| Afnan Perfumes | am Dive | 9am Dive | 2022 |
| Afnan Perfumes | am pour Femme | 9am pour Femme | 2022 |
| Afnan Perfumes | pm | 9pm | 2015 |
| Afnan Perfumes | pm pour Femme | 9pm pour Femme | 2022 |
| Ahsan | Flowers | 1000 Flowers | 2015 |
| Ajmal | Nights | 1001 Nights |  |
| Ajmal | Nights | 1001 Nights |  |
| Ajmal | ever | 4ever |  |
| Al Battash | Al Battash | 2020 |  |
| Al Fakhr | K Pure Silver | 24K Pure Silver | 1981 |
| Al Rehab | Al Rehab | 1975 |  |
| Al Rehab | Al Rehab | 1975 |  |
| Al Rehab | Al Rehab | 2000 |  |
| Al Rehab | ° | 90° |  |
| Al Rehab | ° | 90° |  |
| Al-Jazeera | th Century | 16th Century | 2009 |
| Al-Jazeera | th Century | 17th Century |  |
| Al-Jazeera | th Anniversary | 25th Anniversary | 2015 |
| Al-Jazeera | Al-Jazeera / | 380 Al-Jazeera / | 1983 |
| Al-Jazeera | Al-Jazeera / | 555 Al-Jazeera / | 2002 |
| Al-Jazeera | Al-Jazeera / | 777 Al-Jazeera / | 2002 |
| Alexandria Fragrances | X | 1981X | 2018 |
| Alexandria Fragrances | Seven | 24 Seven |  |
| Alexandria Fragrances | Shades of Grey | 50 Shades of Grey | 2018 |
| Alexandria Fragrances | Fahrenheit | 69 Fahrenheit | 2018 |
| Alkemia | Alkemia | 1891 |  |
| Alviero Martini | A Classe Donna | 1A Classe Donna |  |
| Alyssa Ashley | H for Her | 4H for Her | 1999 |
| Alyssa Ashley | H for Him | 4H for Him | 1999 |
| Alyssa Ashley | H for Him and Her | 4H for Him and Her | 1999 |
| American Eagle | Intense | 1977 Intense | 2002 |
| Amorphous | Amorphous / Black Baccara | 1933 Amorphous / Black Baccara | 2004 |
| Amorphous | 's Goth NYC | 90's Goth NYC |  |
| Anna Zworykina | Days to Summer 150 | 150 Days to Summer 150 | 2007 |
| Arabian Eagle | Arabian Eagle | 222 |  |
| Arabian Oud | Flowers | 1000 Flowers |  |
| Arabian Oud | Flowers | 2000 Flowers |  |
| Arabian Oud | ° for Men | 360° for Men |  |
| Arcana Wildcraft | Arcana Wildcraft | 1816 | 2009 |
| Arcana Wildcraft | Bears | 3 Bears |  |
| Arcana Wildcraft | Apples Grow in Ice | 7 Apples Grow in Ice | 2009 |
| Arome | Carat | 24 Carat | 2003 |
| Arome | Arome / Arochem | 555 Arome / Arochem |  |
| Astrophil & Stella | Days A Week | 8 Days A Week | 2008 |
| Atelier Rebul | 125th Anniversary Limited Collection | 1895 125th Anniversary Limited Collection | 2009 |
| Atkinsons | Flowers 24 Flores | 24 Flowers 24 Flores |  |
| Atkinsons | Old Bond Street | 24 Old Bond Street | 2007 |
| Atkinsons | Old Bond Street Triple Extract | 24 Old Bond Street Triple Extract | 2015 |
| Atkinsons | Old Bond Street Triple Extract Mystic Essence | 24 Old Bond Street Triple Extract Mystic Essence | 1998 |
| Atkinsons | Burlington Arcade | 41 Burlington Arcade |  |
| Atkinsons | Gerrard Street | 44 Gerrard Street |  |
| Avon | Avon | 015 | 2005 |
| Avon | London | 015 London |  |
| Avon | Vegas | 015 Vegas | 2014 |
| Avon | Pulse for Her | 1 Pulse for Her |  |
| Avon | Pulse for Him | 1 Pulse for Him | 2003 |
| Avon | Cape Cod Collection Candlestick - Charisma | 1876 Cape Cod Collection Candlestick - Charisma | 1998 |
| Avon | Cape Cod Collection Salt Shaker - Charisma | 1876 Cape Cod Collection Salt Shaker - Charisma |  |
| Avon | Corvette - Wild Country | 1988 Corvette - Wild Country | 1899 |
| Avon | km/h Electric | 300 km/h Electric | 2007 |
| Avon | 's glam | 50's glam |  |
| Avon | 's mod | 60's mod | 2006 |
| Barrister And Mann | Barrister And Mann | 42 | 2015 |
| BDK Parfums | Saint-Honoré | 312 Saint-Honoré | 2024 |
| Berdoues | Amande & Tonka | 1902 Amande & Tonka | 2017 |
| Berdoues | Avoine & Coquelicot | 1902 Avoine & Coquelicot | 2020 |
| Berdoues | Bergamote Indigo | 1902 Bergamote Indigo | 2017 |
| Berdoues | Bois Ambré | 1902 Bois Ambré | 2017 |
| Berdoues | Cardamomum Vegetalis | 1902 Cardamomum Vegetalis |  |
| Berdoues | Citron Caviar | 1902 Citron Caviar | 2021 |
| Berdoues | Citrus Hesperida | 1902 Citrus Hesperida |  |
| Berdoues | Coton | 1902 Coton |  |
| Berdoues | Cèdre Blanc | 1902 Cèdre Blanc |  |
| Berdoues | Cédrat | 1902 Cédrat | 2018 |
| Berdoues | Figue Blanche | 1902 Figue Blanche | 2016 |
| Berdoues | Figuier & Sichuan | 1902 Figuier & Sichuan | 2018 |
| Berdoues | Fleur d'Oranger | 1902 Fleur d'Oranger | 2021 |
| Berdoues | Freesia & Coton | 1902 Freesia & Coton | 2019 |
| Berdoues | Gingembre Vert | 1902 Gingembre Vert |  |
| Berdoues | Lagon & Fleur de Tiaré | 1902 Lagon & Fleur de Tiaré | 2020 |
| Berdoues | Lavande | 1902 Lavande |  |
| Berdoues | Lavandula Vera | 1902 Lavandula Vera |  |
| Berdoues | Lierre & Bois | 1902 Lierre & Bois | 2017 |
| Berdoues | Mandarine & Cuir | 1902 Mandarine & Cuir | 2015 |
| Berdoues | Mille Fleurs L'Eau | 1902 Mille Fleurs L'Eau | 2018 |
| Berdoues | Musc & Néroli | 1902 Musc & Néroli | 2017 |
| Berdoues | Naturelle | 1902 Naturelle |  |
| Berdoues | Orange Fizz | 1902 Orange Fizz | 2020 |
| Berdoues | Pamplemousse | 1902 Pamplemousse |  |
| Berdoues | Pivoine & Rhubarbe | 1902 Pivoine & Rhubarbe | 2017 |
| Berdoues | Rose | 1902 Rose | 2019 |
| Berdoues | Thea Verde | 1902 Thea Verde |  |
| Berdoues | Thé Blanc | 1902 Thé Blanc | 2018 |
| Berdoues | Thé Vert | 1902 Thé Vert |  |
| Berdoues | Tonique | 1902 Tonique |  |
| Berdoues | Trèfle & Vétiver | 1902 Trèfle & Vétiver | 2017 |
| Berdoues | Verveine Yuzu | 1902 Verveine Yuzu | 2016 |
| Berdoues | Vetiveria Herbacea | 1902 Vetiveria Herbacea |  |
| Berdoues | Viola Odorata | 1902 Viola Odorata |  |
| Berdoues | Violette | 1902 Violette |  |
| Berdoues | Vétiver | 1902 Vétiver |  |
| Berdoues | Ylang & Fleur de Sel | 1902 Ylang & Fleur de Sel | 2019 |
| Bershka | Bershka | 01 |  |
| Bershka | Sunset Rascals | 02 Sunset Rascals | 2015 |
| Black Phoenix Alchemy Lab | th Anniversary - Benitoite Phoenix | 17th Anniversary - Benitoite Phoenix | 2019 |
| Black Phoenix Alchemy Lab | Pencil | 2 Pencil | 2020 |
| Black Ship Grooming Co. | Doubloons | 7 Doubloons | 2010 |
| Boadicea the Victorious | Boadicea the Victorious | 1907 | 2024 |
| Bogue | ,7738 | 0,7738 | 2019 |
| Bogue | Bogue | 10 | 2022 |
| Bogue | Bogue | 20 | 2022 |
| Bois 1920 | Extreme | 1920 Extreme | 2005 |
| Bon Parfumeur | Fleur d'Oranger Petit Grain Bergamote | 001 Fleur d'Oranger Petit Grain Bergamote |  |
| Bon Parfumeur | Mallarino | 002 Mallarino | 2015 |
| Bon Parfumeur | Neroli Jasmin Ambre Blanc | 002 Neroli Jasmin Ambre Blanc |  |
| Bon Parfumeur | x Raphaël Federici | 002 x Raphaël Federici |  |
| Bon Parfumeur | Yuzu Feuilles de Violette Vétiver | 003 Yuzu Feuilles de Violette Vétiver |  |
| Bon Parfumeur | Orange Verte Jacynthe Lierre | 104 Orange Verte Jacynthe Lierre | 2008 |
| Bon Parfumeur | Rose Damascena Davana Vanille | 106 Rose Damascena Davana Vanille | 1984 |
| Bon Parfumeur | Melon d'Eau Groseille Jasmin | 202 Melon d'Eau Groseille Jasmin | 2019 |
| Bon Parfumeur | Framboise Vanille Mûre | 203 Framboise Vanille Mûre |  |
| Bon Parfumeur | x Carne Bollente | 301 x Carne Bollente | 2008 |
| Bon Parfumeur | Piment Baie Rose Benjoin | 303 Piment Baie Rose Benjoin | 2007 |
| Bon Parfumeur | Cèdre Prune Confite Vanille | 401 Cèdre Prune Confite Vanille | 2019 |
| Bubble and Geek | B Baker St | 221B Baker St |  |
| Byredo | Inez & Vinoodh | 1996 Inez & Vinoodh | 2013 |
| California Perfume Company | California Perfume Company | 391 |  |
| Carnival Wax | Carnival Wax | 1971 | 2009 |
| Carolina Herrera | Carolina Herrera | 212 | 1997 |
| Carolina Herrera | Glam | 212 Glam | 2012 |
| Carolina Herrera | Glam Men | 212 Glam Men | 2012 |
| Carolina Herrera | Heroes | 212 Heroes | 2022 |
| Carolina Herrera | H₂O | 212 H₂O | 2003 |
| Carolina Herrera | Ice | 212 Ice | 2010 |
| Carolina Herrera | Men | 212 Men | 1999 |
| Carolina Herrera | Men Aqua | 212 Men Aqua | 2017 |
| Carolina Herrera | Men Heroes | 212 Men Heroes | 2021 |
| Carolina Herrera | Men Heroes x MTV | 212 Men Heroes x MTV | 2024 |
| Carolina Herrera | Men H₂O | 212 Men H₂O | 2003 |
| Carolina Herrera | Men Ice | 212 Men Ice | 2010 |
| Carolina Herrera | Men On Ice 2002 | 212 Men On Ice 2002 | 2002 |
| Carolina Herrera | Men On Ice 2004 | 212 Men On Ice 2004 | 2004 |
| Carolina Herrera | Men On Ice 2005 | 212 Men On Ice 2005 | 2005 |
| Carolina Herrera | Men On Ice 2006 | 212 Men On Ice 2006 | 2006 |
| Carolina Herrera | Men On Ice 2009 | 212 Men On Ice 2009 | 2009 |
| Carolina Herrera | Men Pop! | 212 Men Pop! | 2011 |
| Carolina Herrera | Men Splash 2007 | 212 Men Splash 2007 | 2007 |
| Carolina Herrera | Men Splash 2008 | 212 Men Splash 2008 | 2008 |
| Carolina Herrera | Men Summer 2013 | 212 Men Summer 2013 | 2013 |
| Carolina Herrera | Men White | 212 Men White | 2003 |
| Carolina Herrera | Men x MTV | 212 Men x MTV | 2024 |
| Carolina Herrera | On Ice 2001 | 212 On Ice 2001 | 2001 |
| Carolina Herrera | On Ice 2004 | 212 On Ice 2004 | 2004 |
| Carolina Herrera | On Ice 2005 | 212 On Ice 2005 | 2005 |
| Carolina Herrera | On Ice 2006 | 212 On Ice 2006 | 2006 |
| Carolina Herrera | On Ice 2009 | 212 On Ice 2009 | 2009 |
| Carolina Herrera | Sexy | 212 Sexy | 2005 |
| Carolina Herrera | Sexy Men | 212 Sexy Men | 2006 |
| Carolina Herrera | Splash 2007 | 212 Splash 2007 | 2007 |
| Carolina Herrera | Summer 2013 | 212 Summer 2013 | 2013 |
| Carolina Herrera | Surf | 212 Surf | 2014 |
| Carolina Herrera | Surf Men | 212 Surf Men | 2014 |
| Carolina Herrera | VIP | 212 VIP | 2010 |
| Carolina Herrera | VIP Black | 212 VIP Black | 2017 |
| Carolina Herrera | VIP Black Extra | 212 VIP Black Extra | 2019 |
| Carolina Herrera | VIP Black I ♥ NY | 212 VIP Black I ♥ NY | 2023 |
| Carolina Herrera | VIP Black Red | 212 VIP Black Red | 2020 |
| Carolina Herrera | VIP Black Smiley | 212 VIP Black Smiley | 2022 |
| Carolina Herrera | VIP Black x MTV | 212 VIP Black x MTV | 2024 |
| Carolina Herrera | VIP Club Edition | 212 VIP Club Edition | 2015 |
| Carolina Herrera | VIP Men | 212 VIP Men | 2011 |
| Carolina Herrera | VIP Men Club Edition | 212 VIP Men Club Edition | 2015 |
| Carolina Herrera | VIP Men Party Fever | 212 VIP Men Party Fever | 2018 |
| Carolina Herrera | VIP Men Wild Party | 212 VIP Men Wild Party | 2016 |
| Carolina Herrera | VIP Men Wins | 212 VIP Men Wins | 2021 |
| Carolina Herrera | VIP Party Fever | 212 VIP Party Fever | 2018 |
| Carolina Herrera | VIP Rosé | 212 VIP Rosé | 2014 |
| Carolina Herrera | VIP Rosé Elixir | 212 VIP Rosé Elixir | 2024 |
| Carolina Herrera | VIP Rosé Extra | 212 VIP Rosé Extra | 2019 |
| Carolina Herrera | VIP Rosé I ♥ NY | 212 VIP Rosé I ♥ NY | 2023 |
| Carolina Herrera | VIP Rosé Red | 212 VIP Rosé Red | 2020 |
| Carolina Herrera | VIP Rosé Smiley | 212 VIP Rosé Smiley | 2022 |
| Carolina Herrera | VIP Smiley | 212 VIP Smiley | 2022 |
| Carolina Herrera | VIP Wild Party | 212 VIP Wild Party | 2016 |
| Carolina Herrera | VIP Wins | 212 VIP Wins | 2021 |
| Carolina Herrera | White | 212 White | 2003 |
| Carthusia | Carthusia | 1681 | 2010 |
| Caswell-Massey | Caswell-Massey | 1752 |  |
| CB I Hate Perfume | Tidal Pool | 0071 Tidal Pool | 2004 |
| CB I Hate Perfume | Pumpkin Pie | 0154 Pumpkin Pie | 1998 |
| CB I Hate Perfume | Wet Pavement London | 069 Wet Pavement London |  |
| CB I Hate Perfume | Winter 1972 | 102 Winter 1972 |  |
| CB I Hate Perfume | Greenbriar 1968 | 104 Greenbriar 1968 | 2002 |
| CB I Hate Perfume | Invisible Monster | 106 Invisible Monster | 1998 |
| CB I Hate Perfume | On A Clear Day You Can See Forever | 108 On A Clear Day You Can See Forever | 2007 |
| Cerruti | Acqua Forte | 1881 Acqua Forte | 2013 |
| Cerruti | Amber | 1881 Amber | 2002 |
| Cerruti | Bella Notte pour Femme | 1881 Bella Notte pour Femme | 2014 |
| Cerruti | Bella Notte pour Homme | 1881 Bella Notte pour Homme | 2014 |
| Cerruti | Black | 1881 Black | 2006 |
| Cerruti | Blanc | 1881 Blanc | 2006 |
| Cerruti | Collection | 1881 Collection | 2005 |
| Cerruti | Eau d'Été 2003 pour Femme | 1881 Eau d'Été 2003 pour Femme | 2003 |
| Cerruti | Eau d'Été 2004 pour Femme | 1881 Eau d'Été 2004 pour Femme | 2004 |
| Cerruti | Eau d'Été 2004 pour Homme | 1881 Eau d'Été 2004 pour Homme | 2004 |
| Cerruti | Edition Blanche pour Femme | 1881 Edition Blanche pour Femme | 2015 |
| Cerruti | Edition Blanche pour Homme | 1881 Edition Blanche pour Homme | 2015 |
| Cerruti | en Fleurs | 1881 en Fleurs | 2008 |
| Cerruti | Essentiel | 1881 Essentiel | 2018 |
| Cerruti | Fairplay | 1881 Fairplay | 2011 |
| Cerruti | Fraîcheur d'Eau | 1881 Fraîcheur d'Eau | 2008 |
| Cerruti | Fraîcheur d'Été | 1881 Fraîcheur d'Été | 2009 |
| Cerruti | Intense pour Homme | 1881 Intense pour Homme | 2008 |
| Cerruti | Lumières d'Été | 1881 Lumières d'Été | 2007 |
| Cerruti | pour Femme | 1881 pour Femme | 1995 |
| Cerruti | pour Femme | 1881 pour Femme | 1995 |
| Cerruti | pour Femme | 1881 pour Femme | 2018 |
| Cerruti | pour Homme | 1881 pour Homme | 1990 |
| Cerruti | pour Homme | 1881 pour Homme | 2005 |
| Cerruti | pour Homme | 1881 pour Homme | 2018 |
| Cerruti | Riviera | 1881 Riviera | 2019 |
| Cerruti | Rêve de Roses | 1881 Rêve de Roses | 2023 |
| Cerruti | Signature | 1881 Signature | 2017 |
| Cerruti | Silver | 1881 Silver | 2020 |
| Cerruti | Silver Night | 1881 Silver Night | 2022 |
| Cerruti | Sport | 1881 Sport | 2016 |
| Chanel | Chanel | 1932 | 2012 |
| Chanel | Chanel | 1932 | 2014 |
| Chanel | Chanel | 1932 | 2016 |
| Chanel | Chanel | 1957 | 2018 |
| Chanel | La Pausa | 28 La Pausa | 2007 |
| Chanel | Rue Cambon | 31 Rue Cambon | 2007 |
| Chanel | Rue Cambon | 31 Rue Cambon | 2016 |
| Chatillon Lux | Sheets | 3 Sheets | 2008 |
| Chatillon Lux | Chestnut Street | 88 Chestnut Street | 1993 |
| Chevignon | cc 50cc / 100cc | 30cc 50cc / 100cc | 1996 |
| Chopard | Miglia | 1000 Miglia | 2013 |
| Chopard | Miglia Chrono | 1000 Miglia Chrono | 2017 |
| Chopard | Miglia Extreme | 1000 Miglia Extreme | 2015 |
| Chopard | Vintage Edition | 1927 Vintage Edition | 2016 |
| Chris Adams | st Impression Blue | 1st Impression Blue |  |
| Chris Adams | st Impression Green | 1st Impression Green | 2015 |
| City Rhythm | City Rhythm | 2654 | 2022 |
| Claus Porto | Agua Geranium | 2 Agua Geranium | 2002 |
| Claus Porto | Agua Fougère | 3 Agua Fougère | 2015 |
| Claus Porto | Agua Clementina | 4 Agua Clementina | 2007 |
| Claus Porto | Agua Flores | 6 Agua Flores | 2001 |
| Clive Christian | : Contemporary | 150: Contemporary | 2022 |
| Clive Christian | : Timeless | 150: Timeless | 2022 |
| Clive Christian | Acacia | 1872 Acacia | 2017 |
| Clive Christian | Basil | 1872 Basil | 2018 |
| Clive Christian | Bergamot | 1872 Bergamot | 2017 |
| Clive Christian | for Men | 1872 for Men | 2001 |
| Clive Christian | for Women | 1872 for Women | 2001 |
| Clive Christian | Geranium | 1872 Geranium | 2018 |
| Clive Christian | Jasmine | 1872 Jasmine | 2018 |
| Clive Christian | Leather | 1872 Leather | 2017 |
| Clive Christian | Mandarin | 1872 Mandarin | 2016 |
| Clive Christian | Men - Pure Perfume | 1872 Men - Pure Perfume |  |
| Clive Christian | Orris | 1872 Orris | 2017 |
| Clive Christian | Tarocco Orange | 1872 Tarocco Orange | 2018 |
| Clive Christian | Vetiver | 1872 Vetiver | 2016 |
| Clive Christian | : Iconic Feminine 20: The Feminine Perfume of an Iconic Pair | 20: Iconic Feminine 20: The Feminine Perfume of an Iconic Pair | 2019 |
| Clive Christian | : Iconic Masculine 20: The Masculine Perfume of an Iconic Pair | 20: Iconic Masculine 20: The Masculine Perfume of an Iconic Pair | 2019 |
| Comme des Garçons | 88 | 8 88 | 2007 |
| Common Brimstone | Nights | 1001 Nights |  |
| Coty | Coty | 001 | 2001 |
| Creed | Fleurs | 2000 Fleurs | 2000 |
| Curious Perfume | The Fool | 0 The Fool | 2004 |
| Curious Perfume | The Sun | 19 The Sun |  |
| Curious Perfume | Hermit | 9 Hermit | 2007 |
| D.S. & Durga | Million Year Old Amber | 40 Million Year Old Amber | 2023 |
| Dana | Ks 20 Carats / 20 Quilates | 20 Ks 20 Carats / 20 Quilates | 1933 |
| Daniel Josier | Daniel Josier | 1929 |  |
| Deconstructing Eden | Deconstructing Eden | 510 |  |
| Deconstructing Eden | Deconstructing Eden | 714 |  |
| Deconstructing Eden | Deconstructing Eden | 818 |  |
| Deconstructing Eden | Deconstructing Eden | 916 |  |
| Diptyque | Boulevard Saint Germain | 34 Boulevard Saint Germain | 2011 |
| Diptyque | Boulevard Saint Germain | 34 Boulevard Saint Germain | 2018 |
| Dirty Soul Soap Co. | 's Dream | 90's Dream | 2015 |
| Dolce & Gabbana | La Force | 11 La Force | 2000 |
| Dolce & Gabbana | La Tempérance | 14 La Tempérance | 2011 |
| Dolce & Gabbana | Le Fou | 21 Le Fou | 2011 |
| Dolce & Gabbana | L'Empereur | 4 L'Empereur | 2009 |
| Dr. Jon's | Dr. Jon's | 13 |  |
| Dr. Jon's | East and 51St | 53 East and 51St |  |
| DSH Perfumes | ,000 Lilies | 1,000 Lilies | 2010 |
| Dsquared² | Wood | 2 Wood | 2021 |
| Duftanker MGO Duftmanufaktur | Memory | 1981 Memory |  |
| Elizabeth Arden | th Avenue | 5th Avenue | 1996 |
| Elizabeth Arden | th Avenue | 5th Avenue | 1996 |
| Elizabeth Arden | th Avenue After Five | 5th Avenue After Five | 2005 |
| Elizabeth Arden | th Avenue Gold | 5th Avenue Gold | 2010 |
| Elizabeth Arden | th Avenue Nights | 5th Avenue Nights | 2008 |
| Elizabeth Arden | th Avenue NYC | 5th Avenue NYC | 2012 |
| Elizabeth Arden | th Avenue NYC Dream | 5th Avenue NYC Dream | 2024 |
| Elizabeth Arden | th Avenue NYC Lights | 5th Avenue NYC Lights | 2017 |
| Elizabeth Arden | th Avenue NYC Live | 5th Avenue NYC Live | 2018 |
| Elizabeth Arden | th Avenue NYC Love | 5th Avenue NYC Love | 2022 |
| Elizabeth Arden | th Avenue NYC Premiere | 5th Avenue NYC Premiere | 2015 |
| Elizabeth Arden | th Avenue NYC Pulse | 5th Avenue NYC Pulse | 2023 |
| Elizabeth Arden | th Avenue NYC Red | 5th Avenue NYC Red | 2019 |
| Elizabeth Arden | th Avenue NYC Vibe | 5th Avenue NYC Vibe | 2020 |
| Elizabeth Arden | th Avenue Only NYC | 5th Avenue Only NYC | 2016 |
| Elizabeth Arden | th Avenue Royale | 5th Avenue Royale | 2017 |
| Elizabeth Arden | th Avenue Style | 5th Avenue Style | 2009 |
| Elizabeth Arden | th Avenue Uptown NYC | 5th Avenue Uptown NYC | 2017 |
| Emper | ° Degrees | 110° Degrees | 1963 |
| Emper | ° Degrees Essential | 110° Degrees Essential |  |
| Emper | to 9 pour Femme | 9 to 9 pour Femme | 2015 |
| Emper | to 9 pour Homme | 9 to 9 pour Homme |  |
| Ensar Oud | Ensar Oud / Oriscent | 1984 Ensar Oud / Oriscent | 2022 |
| essence | Every 1 | 4 Every 1 | 2018 |
| Etat Libre d'Orange | Years | 500 Years | 2019 |
| Etnia | Factory, Beijing | 798 Factory, Beijing | 2008 |
| Ex Nihilo | Wonders | 10019 Wonders | 2019 |
| Express | Express for Women | 1 Express for Women | 2003 |
| Express | Express for Men | 10 Express for Men |  |
| Express | (black) | 1980 (black) |  |
| Express | Express for Men | 2 Express for Men |  |
| Express | Express for Women | 2 Express for Women | 2007 |
| Express | Express for Women | 4 Express for Women | 2009 |
| Express | Express for Men | 5 Express for Men |  |
| Express | Express for Women | 5 Express for Women | 2003 |
| Express | Express for Men | 6 Express for Men | 1968 |
| Express | Express for Women | 6 Express for Women | 2007 |
| Express | Express for Men | 7 Express for Men | 2007 |
| Express | Express for Men | 8 Express for Men | 2008 |
| Express | Express for Men | 9 Express for Men | 2019 |
| Faberlic | Element | 8 Element |  |
| Faberlic | Element Sport | 8 Element Sport |  |
| Fairytail Parfum | Sleeping Princes and the Kingdom of Dreams - Apis 夢王国と眠れる100人の王子様 - | 100 Sleeping Princes and the Kingdom of Dreams - Apis 夢王国と眠れる100人の王子様 - | 2010 |
| Fairytail Parfum | Sleeping Princes and the Kingdom of Dreams - Inui 夢王国と眠れる100人の王子様 - | 100 Sleeping Princes and the Kingdom of Dreams - Inui 夢王国と眠れる100人の王子様 - | 2015 |
| Fairytail Parfum | Sleeping Princes and the Kingdom of Dreams - Lullus 夢王国と眠れる100人の王子様 - | 100 Sleeping Princes and the Kingdom of Dreams - Lullus 夢王国と眠れる100人の王子様 - | 1996 |
| Fairytail Parfum | Sleeping Princes and the Kingdom of Dreams - Sky 夢王国と眠れる100人の王子様 - | 100 Sleeping Princes and the Kingdom of Dreams - Sky 夢王国と眠れる100人の王子様 - | 2010 |
| Fairytail Parfum | Sleeping Princes and the Kingdom of Dreams - Tiga 夢王国と眠れる100人の王子様 - ティー | 100 Sleeping Princes and the Kingdom of Dreams - Tiga 夢王国と眠れる100人の王子様 - ティー |  |
| Fairytail Parfum | Sleeping Princes and the Kingdom of Dreams - Will 夢王国と眠れる100人の王子様 - | 100 Sleeping Princes and the Kingdom of Dreams - Will 夢王国と眠れる100人の王子様 - | 2001 |
| Faiz Niche | Faiz Niche | 1968 |  |
| Faiz Niche | Faiz Niche | 1970 |  |
| Faiz Niche | Faiz Niche | 1978 | 2001 |
| Farmacia SS. Annunziata | Farmacia SS. Annunziata | 450 | 2011 |
| Farmacia SS. Annunziata | Farmacia SS. Annunziata | 450 |  |
| Ferrari | GT | 456 GT |  |
| Ferrari | TR | 512 TR |  |
| Floris | Floris | 1927 | 2018 |
| Floris | Floris | 1962 | 2016 |
| Floris | Floris | 1976 | 2016 |
| Floris | Floris | 1988 | 2016 |
| Floris | Floris | 280 | 2010 |
| For Strange Women | For Strange Women | 1993 | 2006 |
| Frapin | Frapin | 1270 | 2008 |
| Frapin | Extrême | 1270 Extrême | 2022 |
| Frapin | Frapin | 1697 | 2011 |
| Frau Tonis Parfum | Seigneur | 03 Seigneur |  |
| Frau Tonis Parfum | Feige | 44 Feige |  |
| Frau Tonis Parfum | New York | 68 New York | 2019 |
| Frederic M | Frederic M | 1983 | 1996 |
| Frederic M | ème Sens pour Homme | 7ème Sens pour Homme |  |
| Galimard | Galimard | 1 |  |
| Galimard | Galimard | 1 |  |
| Galimard | Galimard | 1 |  |
| Galimard | Galimard | 1747 |  |
| Galimard | Galimard | 1747 |  |
| Galimard | Galimard | 1747 |  |
| Galimard | Galimard | 9 |  |
| Ganache Parfums | % Pure Love | 100% Pure Love |  |
| Ganache Parfums | Ganache Parfums | 812 | 2015 |
| Ganache Parfums | Ganache Parfums | 878 |  |
| Georges Rech | Jours au Paradis | 3 Jours au Paradis |  |
| Ghawali | Walls | 4 Walls | 2023 |
| Ghawali | Walls | 4 Walls | 2023 |
| Ghawali | PM in Saudi | 9 PM in Saudi | 2023 |
| Ghawali | PM in Saudi | 9 PM in Saudi | 2023 |
| Ghost Ship | Ghost Ship | 1893 |  |
| Ghost Ship | Ghost Ship | 1929 |  |
| Gritti | 68 | 19 68 | 2019 |
| Gucci | Gucci | 1921 | 2021 |
| Guerlain | Ans de Créations | 180 Ans de Créations | 2008 |
| Guerlain | 2018 Édition 190ème Anniversaire | 1828-2018 Édition 190ème Anniversaire | 2018 |
| Henry Jacques | Henry Jacques | 1995 |  |
| Hermès | , Faubourg | 24, Faubourg | 1995 |
| Hermès | , Faubourg | 24, Faubourg | 1995 |
| Hermès | , Faubourg | 24, Faubourg |  |
| Hermès | , Faubourg Eau Délicate | 24, Faubourg Eau Délicate | 2003 |
| Heymountain Cosmetics | s Absolute | 1920s Absolute | 2017 |
| Histoires de Parfums | Histoires de Parfums | 1472 | 2021 |
| Histoires de Parfums | Histoires de Parfums | 1725 |  |
| Histoires de Parfums | Histoires de Parfums | 1740 | 2008 |
| Histoires de Parfums | Histoires de Parfums | 1804 | 1999 |
| Histoires de Parfums | Histoires de Parfums | 1826 | 2001 |
| Histoires de Parfums | Histoires de Parfums | 1828 | 1999 |
| Histoires de Parfums | Histoires de Parfums | 1831 | 1998 |
| Histoires de Parfums | Histoires de Parfums | 1831 | 2015 |
| Histoires de Parfums | Histoires de Parfums | 1873 | 2001 |
| Histoires de Parfums | Histoires de Parfums | 1875 | 2014 |
| Histoires de Parfums | Histoires de Parfums | 1875 | 2015 |
| Histoires de Parfums | Histoires de Parfums | 1876 | 2001 |
| Histoires de Parfums | Moulin Rouge | 1889 Moulin Rouge | 2010 |
| Histoires de Parfums | Histoires de Parfums | 1890 | 2014 |
| Histoires de Parfums | Histoires de Parfums | 1890 |  |
| Histoires de Parfums | Histoires de Parfums | 1899 | 2013 |
| Histoires de Parfums | Histoires de Parfums | 1904 | 2014 |
| Histoires de Parfums | Histoires de Parfums | 1904 | 2015 |
| Histoires de Parfums | Histoires de Parfums | 1926 | 2007 |
| Histoires de Parfums | Histoires de Parfums | 1926 | 2015 |
| Histoires de Parfums | Histoires de Parfums | 1969 | 1970 |
| Histoires de Parfums | Histoires de Parfums | 7753 | 2020 |
| Holy Oud | Holy Oud | 3 | 2022 |
| J.F. Schwarzlose Berlin | A-33 | 1A-33 |  |
| J.F. Schwarzlose Berlin | A-33 | 1A-33 | 2012 |
| J.F. Schwarzlose Berlin | \|20 | 20\|20 | 2019 |
| James Bond 007 | for Women | 007 for Women | 2015 |
| James Bond 007 | for Women II | 007 for Women II | 2016 |
| James Bond 007 | for Women III | 007 for Women III | 2017 |
| James Bond 007 | pour Femme | 007 pour Femme | 2020 |
| Jean Marc | Jean Marc | 2009 |  |
| Jean Patou | Jean Patou | 1000 | 1972 |
| Jean Patou | Jean Patou | 1000 | 1972 |
| Jean Patou | Jean Patou | 1000 |  |
| Jean Patou | en Patou | 2000 en Patou | 2000 |
| Jequiti | ° for Men | 41° for Men | 2014 |
| Jequiti | ° for Women | 41° for Women | 2014 |
| Jousset Parfums | Gourmands | 500 Gourmands | 2022 |
| Jovoy | Conduit St | 21 Conduit St | 2020 |
| Karen Low | ° pour Homme | 37° pour Homme |  |
| Kenzo | :10 AM in Sicilia | 10:10 AM in Sicilia | 2011 |
| Kenzo | :40 PM in Madagascar | 5:40 PM in Madagascar | 2009 |
| Kenzo | :15 AM in Bali | 7:15 AM in Bali | 2008 |
| Kiton | Ciro | 6 Ciro | 2022 |
| Koton | Gardenia | 88 Gardenia | 2003 |
| Koton | Petitgrain | 88 Petitgrain |  |
| L'Amande | L'Amande | 1884 | 2009 |
| L'Artisan Parfumeur | Obscuratio | 25 Obscuratio | 2021 |
| L'Artisan Parfumeur | Abyssae | 33 Abyssae | 2022 |
| L'Artisan Parfumeur | Crepusculum Mirabile | 63 Crepusculum Mirabile | 2021 |
| L'Erbolario | Rosa | 3 Rosa | 2012 |
| L'Occitane en Provence | Reines | 4 Reines |  |
| La Rive | Love | 2 Love |  |
| La Rive | Femme | 305 Femme |  |
| La Rive | Homme | 305 Homme |  |
| La Rive | Prestige | 315 Prestige |  |
| La Rive | Prestige Pink | 315 Prestige Pink |  |
| LabSolue | Bergamotto | 101 Bergamotto |  |
| LabSolue | Mandarine | 102 Mandarine |  |
| LabSolue | Mirto | 103 Mirto |  |
| LabSolue | Gelso | 104 Gelso |  |
| LabSolue | Fresia | 12 Fresia |  |
| LabSolue | Angelica | 14 Angelica | 1998 |
| LabSolue | Lavanda | 15 Lavanda |  |
| LabSolue | Oud | 16 Oud |  |
| LabSolue | Legno Di Guaiaco | 19 Legno Di Guaiaco |  |
| LabSolue | Gardenia | 20 Gardenia |  |
| LabSolue | Ulivo | 201 Ulivo |  |
| LabSolue | Fico | 202 Fico |  |
| LabSolue | Melograno | 203 Melograno |  |
| LabSolue | Nespolo | 204 Nespolo |  |
| LabSolue | Liquidambar | 207 Liquidambar |  |
| LabSolue | Cipriolo | 208 Cipriolo |  |
| LabSolue | Styrax | 209 Styrax |  |
| Lambre | % Man | 100% Man |  |
| Lambre | % Woman | 100% Woman |  |
| Lancôme | et Une Rôse | 2000 et Une Rôse | 1999 |
| Lattafa | Carat Pure Gold | 24 Carat Pure Gold |  |
| Lattafa | Carat White Gold | 24 Carat White Gold |  |
| Le Galion | Le Galion | 222 | 1932 |
| Le Monde Gourmand | Le Monde Gourmand | 000 | 2023 |
| Le Monde Gourmand | Le Monde Gourmand | 000 |  |
| Le Parfumoir de Grasse Lynne de R. | Saisons - Automne | 4 Saisons - Automne |  |
| Le Parfumoir de Grasse Lynne de R. | Saisons - Hiver | 4 Saisons - Hiver |  |
| Le Parfumoir de Grasse Lynne de R. | Saisons - Printemps | 4 Saisons - Printemps |  |
| Le Ré Noir | Vetiver di Genova | 116 Vetiver di Genova |  |
| Le Ré Noir | Tabac du Chaman | 126 Tabac du Chaman |  |
| Le Ré Noir | «H» | 129 «H» |  |
| Le Ré Noir | Parfum Exaltant | 131 Parfum Exaltant |  |
| Le Ré Noir | Délice du Figuier | 140 Délice du Figuier |  |
| Le Ré Noir | Pouvoir Absolu | 154 Pouvoir Absolu |  |
| Le Ré Noir | Méditation de la Lune | 157 Méditation de la Lune |  |
| Le Ré Noir | À L'Apogée de Vert | 164 À L'Apogée de Vert | 1971 |
| Le Ré Noir | Silence du Soir | 165 Silence du Soir |  |
| Le Ré Noir | Aquarelle Tubéreuse | 195 Aquarelle Tubéreuse |  |
| Le Ré Noir | Miss ''N'' | 208 Miss ''N'' |  |
| Le Ré Noir | Mon Vetiver Narcotique | 211 Mon Vetiver Narcotique |  |
| Le Ré Noir | L'Âme de Vétiver | 214 L'Âme de Vétiver | 2019 |
| Le Ré Noir | Tabou | 220 Tabou | 2003 |
| Le Ré Noir | Santal gourmande | 240 Santal gourmande |  |
| Le Ré Noir | L'Arbre amère | 245 L'Arbre amère |  |
| Le Ré Noir | Chef est en vacances | 251 Chef est en vacances |  |
| Le Ré Noir | Neuf | 253 Neuf |  |
| Le Ré Noir | Blanc | 261 Blanc |  |
| Le Ré Noir | Tabac Écarlate | 455 Tabac Écarlate |  |
| LEN Fragrance | in Macao | 27 in Macao | 2021 |
| Linn Young | To Tango | 2 To Tango | 2009 |
| Loewe | Loewe | 001 | 2019 |
| Loewe | Man | 001 Man | 2016 |
| Loewe | Man | 001 Man | 2017 |
| Loewe | Woman | 001 Woman | 2015 |
| Loewe | Woman | 001 Woman | 2017 |
| Loewe | Loewe | 7 | 2010 |
| Loewe | Anónimo | 7 Anónimo | 2016 |
| Loewe | Cobalt | 7 Cobalt | 2021 |
| Loewe | Edición 120 Aniversario Juan de la Cierva | 7 Edición 120 Aniversario Juan de la Cierva | 2016 |
| Loewe | Natural | 7 Natural | 2012 |
| Loewe | Plata | 7 Plata | 2019 |
| Loewe | Sport | 7 Sport | 2014 |
| Lost Tribe | Pillars | 4 Pillars | 2023 |
| Lotto | Navy for Him | 2 Navy for Him |  |
| Lotto | Pink for Her | 2 Pink for Her |  |
| Lotto | Royal for Him | 2 Royal for Him |  |
| Lotto | Shocking for Her | 2 Shocking for Her |  |
| Lush | Kisses Deep | 1000 Kisses Deep | 2004 |
| Lush | High Street HQ | 29 High Street HQ | 2013 |
| Lush | :20PM | 4:20PM | 2021 |
| M. Asam | M. Asam | 2007 | 2007 |
| M. Asam | M. Asam | 2008 | 2008 |
| M. Asam | M. Asam | 2010 | 2010 |
| M. Asam | M. Asam | 2011 | 2013 |
| M. Asam | M. Asam | 2012 | 2012 |
| M. Asam | M. Asam | 2013 | 2013 |
| M. Asam | M. Asam | 2014 | 2014 |
| M. Asam | M. Asam | 2015 | 2015 |
| M. Asam | M. Asam | 2016 | 2016 |
| M. Asam | M. Asam | 2017 | 2007 |
| M. Asam | M. Asam | 2018 | 2018 |
| M. Asam | M. Asam | 2019 | 2019 |
| M. Asam | M. Asam | 2020 | 2020 |
| M. Asam | Everybody's Darling | 2021 Everybody's Darling | 2021 |
| M. Asam | Magnificent Magnolia | 2022 Magnificent Magnolia | 2022 |
| M. Micallef | Years Anniversary | 20 Years Anniversary | 2016 |
| M. Micallef | Anniversary | 25 Anniversary | 2021 |
| Maison Francis Kurkdjian | Maison Francis Kurkdjian | 724 | 2022 |
| Maison Francis Kurkdjian | Maison Francis Kurkdjian | 754 | 2012 |
| Marcel Guerlain | et 9 | 8 et 9 | 1927 |
| Marilyn Miglin | Marilyn Miglin | 112 | 2010 |
| Marilyn Miglin | Guilty Pleasure | 112 Guilty Pleasure |  |
| Max Joacim | Max Joacim | 1917 |  |
| Max Joacim | Surrounded | 44500 Surrounded |  |
| Maïssa | Rue Scribe | 4 Rue Scribe | 2023 |
| Maïssa | Avenue | 66 Avenue |  |
| MCM | MCM | 1900 | 2005 |
| MCM | MCM | 1900 |  |
| MCM | MCM | 1900 |  |
| MCM | (Eau Fraiche) | 1900 (Eau Fraiche) |  |
| Meo Fusciuni | # Nota di Viaggio (Rites de Passage) | 1 # Nota di Viaggio (Rites de Passage) | 2010 |
| Meo Fusciuni | # Nota di Viaggio (Shukran…) | 2 # Nota di Viaggio (Shukran…) | 1999 |
| Meo Fusciuni | # Nota di Viaggio (Ciavuru d'Amuri) | 3 # Nota di Viaggio (Ciavuru d'Amuri) | 2010 |
| Meo Fusciuni | # Nota di Viaggio (Ciavuru d'Amuri) | 3 # Nota di Viaggio (Ciavuru d'Amuri) | 2011 |
| Mercadona | Sport Water | 9.60 Sport Water | 2006 |
| Michael Malul | Santorini | 138 Santorini | 1990 |
| Michael Malul | Spice | 139 Spice | 2020 |
| Michael Malul | Blue | 140 Blue | 2020 |
| Michael Malul | Bloom | 144 Bloom | 2020 |
| Michael Malul | Candy | 173 Candy | 2020 |
| Michael Malul | Sparkle | 293 Sparkle |  |
| Michael Malul | Nightfall | 508 Nightfall |  |
| Michael Malul | Black Tie | 511 Black Tie | 2020 |
| Michael Malul | Bali | 593 Bali | 2016 |
| Michael Malul | San Lucas | 831 San Lucas |  |
| Milton-Lloyd | Homme | 331 Homme |  |
| Molinard | Molinard | 160 | 2009 |
| Molinard | Molinard | 55 | 1951 |
| Nabeel | Nabeel | 713 |  |
| New Brand | New Brand | 1905 |  |
| Next | Vetiver & Guaiacwood | 1 Vetiver & Guaiacwood |  |
| Next | Bergamot & Oakmoss | 2 Bergamot & Oakmoss |  |
| Next | Neroli & Black Pepper | 3 Neroli & Black Pepper |  |
| Nike | Blue Fantasy | 150 Blue Fantasy | 1998 |
| Nike | Hidden Desire | 150 Hidden Desire | 1995 |
| Nike | On Fire | 150 On Fire |  |
| Nike | Spicy Love | 150 Spicy Love |  |
| Nike | th Element Man | 5th Element Man |  |
| Nike | th Element Woman | 5th Element Woman |  |
| Nobile 1942 | ١٠٠١ | 1001 ١٠٠١ | 2017 |
| Nocturne Alchemy | Michael | 7 Michael | 2000 |
| Nocturne Alchemy | Remiel | 7 Remiel | 2003 |
| Nocturne Alchemy | Uriel | 7 Uriel | 2003 |
| NSHQ | NSHQ | 55 |  |
| Nóvaya Zaryá | let Velikoj Pobedy 65 | 65 let Velikoj Pobedy 65 | 2010 |
| O Boticário | Tentações - Egeo Agarre | 7 Tentações - Egeo Agarre | 2015 |
| O Boticário | Tentações - Egeo Deseje | 7 Tentações - Egeo Deseje | 2015 |
| O'Driù | O'Driù | 42 | 2014 |
| Odin New York | Auriel | 00 Auriel | 2015 |
| Odin New York | Sunda 01 Nomad | 01 Sunda 01 Nomad | 2009 |
| Odin New York | Owari | 02 Owari | 2009 |
| Odin New York | Century | 03 Century | 2009 |
| Odin New York | Petrana | 04 Petrana | 2010 |
| Odin New York | Amanu | 06 Amanu | 2011 |
| Odin New York | Tanoke | 07 Tanoke | 2011 |
| Odin New York | Seylon | 08 Seylon | 2012 |
| Odin New York | Posala | 09 Posala | 2012 |
| Odin New York | Roam | 10 Roam | 2013 |
| Odin New York | Semma | 11 Semma | 2013 |
| Odin New York | Lacha | 12 Lacha | 2015 |
| Odoratika | Odoratika | 101 | 2019 |
| Odoratika | Xrizantem 9 | 9 Xrizantem 9 | 2017 |
| Olo | NW 4 | 15 NW 4 | 2018 |
| Ormonde Jayne | Ormonde Jayne | 1909 | 2023 |
| Ormonde Jayne | Ormonde Jayne | 1984 | 2023 |
| Ormonde Jayne | Ormonde Jayne | 2019 | 2023 |
| Paco Rabanne | Million | 1 Million | 2008 |
| Paco Rabanne | Million Absolutely Gold | 1 Million Absolutely Gold | 2012 |
| Paco Rabanne | Million Cologne | 1 Million Cologne | 2015 |
| Paco Rabanne | Million Elixir | 1 Million Elixir | 2022 |
| Paco Rabanne | Million Golden Oud | 1 Million Golden Oud | 2023 |
| Paco Rabanne | Million Intense | 1 Million Intense | 2013 |
| Paco Rabanne | Million Lucky | 1 Million Lucky | 2018 |
| Paco Rabanne | Million Parfum | 1 Million Parfum | 2020 |
| Paco Rabanne | Million Privé | 1 Million Privé | 2016 |
| Paco Rabanne | Million Royal | 1 Million Royal | 2023 |
| Parfum d'Empire | Fleurs | 3 Fleurs | 2009 |
| Parfumlovers | FIFA World Cup Germany | 2006 FIFA World Cup Germany | 2006 |
| Parfumlovers | FIFA World Cup Brasil - Passion Man | 2014 FIFA World Cup Brasil - Passion Man | 2014 |
| Parfumlovers | FIFA World Cup Brazil - Classic Woman | 2014 FIFA World Cup Brazil - Classic Woman | 2014 |
| Parfumlovers | FIFA World Cup Brazil - Passion Woman | 2014 FIFA World Cup Brazil - Passion Woman | 2014 |
| Parfums et Senteurs du Pays Basque | Place des Vosges | 18 Place des Vosges | 2009 |
| Pell Wall Perfumes | Pell Wall Perfumes | 1953 | 2012 |
| Perry Ellis | Intense | 18 Intense | 2010 |
| Perry Ellis | Sensual | 18 Sensual | 2010 |
| Perry Ellis | ° Black for Men | 360° Black for Men | 2006 |
| Perry Ellis | ° Black for Women | 360° Black for Women | 2006 |
| Perry Ellis | ° Blue for Men | 360° Blue for Men | 1996 |
| Perry Ellis | ° Collection for Men | 360° Collection for Men |  |
| Perry Ellis | ° Collection for Women | 360° Collection for Women | 2007 |
| Perry Ellis | ° Collection Noir | 360° Collection Noir | 2017 |
| Perry Ellis | ° Collection Rosé | 360° Collection Rosé | 2017 |
| Perry Ellis | ° Coral | 360° Coral | 2014 |
| Perry Ellis | ° for Men | 360° for Men | 1995 |
| Perry Ellis | ° for Women | 360° for Women | 1993 |
| Perry Ellis | ° for Women | 360° for Women | 1993 |
| Perry Ellis | ° for Women | 360° for Women |  |
| Perry Ellis | ° Green | 360° Green | 2013 |
| Perry Ellis | ° Pink | 360° Pink | 2012 |
| Perry Ellis | ° Purple | 360° Purple | 2014 |
| Perry Ellis | ° Red for Men | 360° Red for Men | 2003 |
| Perry Ellis | ° Red for Women | 360° Red for Women | 2003 |
| Perry Ellis | ° Very Blue | 360° Very Blue |  |
| Perry Ellis | ° White for Men | 360° White for Men | 2005 |
| Perry Ellis | ° White for Women | 360° White for Women | 2005 |
| Pierre Guillaume | Cozé | 02 Cozé | 2002 |
| Pierre Guillaume | Cuir Venenum | 03 Cuir Venenum | 2004 |
| Pierre Guillaume | SolSekia | 07 SolSekia | 2021 |
| Pierre Guillaume | Spicematic | 11.2 Spicematic | 2020 |
| Pierre Guillaume | Un Crime Exotique | 12.1 Un Crime Exotique | 2006 |
| Pierre Guillaume | La Nymphe & Le Poète | 13.1 La Nymphe & Le Poète | 2022 |
| Pierre Guillaume | Cuir d'Iris | 14.1 Cuir d'Iris | 2007 |
| Pierre Guillaume | Costume Liquide | 14.2 Costume Liquide | 2023 |
| Pierre Guillaume | Hapyang | 15.1 Hapyang | 2020 |
| Pierre Guillaume | Praliné de Santal | 18.1 Praliné de Santal | 2011 |
| Pierre Guillaume | Cozé Verdé | 2.1 Cozé Verdé | 2012 |
| Pierre Guillaume | Sorong | 20.1 Sorong | 2019 |
| Pierre Guillaume | Orchidivy | 21.1 Orchidivy | 2024 |
| Pierre Guillaume | Tigre d'Eau | 22.1 Tigre d'Eau | 2023 |
| Pierre Guillaume | Jasmagonda | 23.1 Jasmagonda | 2018 |
| Pierre Guillaume | Limanakia | 27 Limanakia | 2016 |
| Pierre Guillaume | Peau d'Ambre | 28 Peau d'Ambre |  |
| Pierre Guillaume | Itabaïa | 29 Itabaïa | 2021 |
| Pierre Guillaume | Arabian Horse | 3.1 Arabian Horse | 2012 |
| Pierre Guillaume | Alphaora | 30 Alphaora | 2021 |
| Pierre Guillaume | Tonka Bodykon | 31 Tonka Bodykon | 2022 |
| Pierre Guillaume | L'Air & L'Eros | 31.1 L'Air & L'Eros | 2023 |
| Pierre Guillaume | Grand Siècle Intense | 7.1 Grand Siècle Intense | 2021 |
| Pierre Guillaume | Morning in Tipasa | 7.2 Morning in Tipasa | 2021 |
| Place des Lices | Place des Lices | 1900 |  |
| Possets | Proof Egg Nogg | 1000 Proof Egg Nogg | 2009 |
| Possets | Roses | 1000 Roses | 2017 |
| Possets | Possets | 10000 | 2010 |
| Possets | Carnations | 14 Carnations | 2014 |
| Possets | Overture | 1812 Overture | 2014 |
| Possets | st Sleep | 1st Sleep | 2009 |
| Possets | 1/2 Horsemen of the Apocalypse | 3 1/2 Horsemen of the Apocalypse | 2011 |
| Possets | Days of Peace and Music | 3 Days of Peace and Music | 2019 |
| Possets | Possets | 301 | 2010 |
| Possets | Reservoir Road N.W. | 3336 Reservoir Road N.W. | 2015 |
| Possets | :5:8 | 3:5:8 | 2013 |
| Possets | Seasons Summer | 4 Seasons Summer | 2015 |
| Profumi del Forte | Parfum | 150 Parfum | 2011 |
| Prouvé | Green Apple Magnolia Cucumber | 1 Green Apple Magnolia Cucumber |  |
| Prouvé | Orchid Tea Leaf Bergamot | 11 Orchid Tea Leaf Bergamot |  |
| Prouvé | Sea Notes Orange Cedar | 14 Sea Notes Orange Cedar |  |
| Prouvé | Strawberry Cherry Caramel | 15 Strawberry Cherry Caramel |  |
| Prouvé | Pear Mint Basil | 16 Pear Mint Basil |  |
| Prouvé | Jasmine Passion Flower Vanilla | 17 Jasmine Passion Flower Vanilla |  |
| Prouvé | Coffee Pink Pepper Tonka Bean | 18 Coffee Pink Pepper Tonka Bean |  |
| Prouvé | Jasmine Melon Cedar | 19 Jasmine Melon Cedar |  |
| Prouvé | Green Apple Cinnamon Olive Tree | 2 Green Apple Cinnamon Olive Tree |  |
| Prouvé | Cinnamon Rose Leather Notes | 20 Cinnamon Rose Leather Notes |  |
| Prouvé | Lemon Leather Notes Ambergris | 22 Lemon Leather Notes Ambergris |  |
| Prouvé | Oud Rosewood Vanilla | 26 Oud Rosewood Vanilla |  |
| Prouvé | Raspberry Jasmine Honey | 27 Raspberry Jasmine Honey | 2004 |
| Prouvé | Bergamot Papaya Nutmeg | 28 Bergamot Papaya Nutmeg |  |
| Prouvé | Lychee Peach Musk | 29 Lychee Peach Musk |  |
| Prouvé | Rose Orange Patchouli | 3 Rose Orange Patchouli |  |
| Prouvé | Green Apple Lavender Fir | 30 Green Apple Lavender Fir |  |
| Prouvé | Peony Rose Pink Pepper | 31 Peony Rose Pink Pepper |  |
| Prouvé | Grapefruit Violet Leather Notes | 32 Grapefruit Violet Leather Notes |  |
| Prouvé | Freesia Rose Patchouli | 33 Freesia Rose Patchouli |  |
| Pull & Bear | _her_ | 1991 _her_ | 2015 |
| Pull & Bear | _him_ | 1991 _him_ | 2015 |
| Pull & Bear | T4 | 6061 T4 | 2019 |
| Pull & Bear | T6 | 7075 T6 | 2019 |
| Pure Home Couture | Lime + Geranium | 35 Lime + Geranium | 2019 |
| QueenB | QueenB | 1101 |  |
| Raphael Rosalee | X7 Heroes Only | 7X7 Heroes Only |  |
| Raphael Rosalee | x7 Woman | 7x7 Woman |  |
| Ricarda M. | Ricarda M. | 65 |  |
| River Island | Black for Men | 1 Black for Men |  |
| Roberto Ugolini | Rosso | 17 Rosso | 2019 |
| Roberto Ugolini | Rosso | 4 Rosso | 2021 |
| Rogue | Rogue | 40 | 2019 |
| Roja Parfums | Roja Parfums | 51 | 1999 |
| Roja Parfums | Roja Parfums | 51 | 2012 |
| Roja Parfums | Roja Parfums | 51 | 2015 |
| Roja Parfums | Essence de Parfum | 51 Essence de Parfum | 2021 |
| Roja Parfums | pour Homme | 51 pour Homme | 2015 |
| Roja Parfums | pour Homme | 51 pour Homme | 2017 |
| Rosendo Mateu - Olfactive Expressions | Bergamot, Tea Leaf, Sandal Wood | 1 Bergamot, Tea Leaf, Sandal Wood | 2015 |
| Rosendo Mateu - Olfactive Expressions | : Floral, Origin, Natural | 1968: Floral, Origin, Natural | 2023 |
| Rosendo Mateu - Olfactive Expressions | : Tonka, Expansion, Glamour | 1970: Tonka, Expansion, Glamour | 2023 |
| Rosendo Mateu - Olfactive Expressions | : Ozone, Mastery, Modernity | 1988: Ozone, Mastery, Modernity | 2023 |
| Rosendo Mateu - Olfactive Expressions | Citrus, Wood, Suede Leather | 2 Citrus, Wood, Suede Leather | 2012 |
| Rosendo Mateu - Olfactive Expressions | Lavender, Spicy, Chocolate | 2 Lavender, Spicy, Chocolate | 2015 |
| Rosendo Mateu - Olfactive Expressions | : Oriental, Heritage, Tradition | 2010: Oriental, Heritage, Tradition | 2023 |
| Rosendo Mateu - Olfactive Expressions | Saffron, Oud, Vanilla | 4 Saffron, Oud, Vanilla | 2015 |
| Rosendo Mateu - Olfactive Expressions | Floral, Amber, Sensual Musk | 5 Floral, Amber, Sensual Musk | 2017 |
| Rosendo Mateu - Olfactive Expressions | Jasmin, Sandalwood, Oriental Musk | 6 Jasmin, Sandalwood, Oriental Musk | 2019 |
| Rosendo Mateu - Olfactive Expressions | Patchouli, Oud, Vanilla | 7 Patchouli, Oud, Vanilla | 1999 |
| Rosendo Mateu - Olfactive Expressions | Fruity, Amber, Exotic Musk | 8 Fruity, Amber, Exotic Musk | 2024 |
| Réminiscence | Ans d'Amour | 2000 Ans d'Amour |  |
| S.T. Dupont | Avenue Montaigne pour Femme | 58 Avenue Montaigne pour Femme | 2012 |
| S.T. Dupont | Avenue Montaigne pour Femme Limited Edition | 58 Avenue Montaigne pour Femme Limited Edition | 2013 |
| S.T. Dupont | Avenue Montaigne pour Homme | 58 Avenue Montaigne pour Homme | 2012 |
| S.T. Dupont | Avenue Montaigne pour Homme Limited Edition | 58 Avenue Montaigne pour Homme Limited Edition | 2013 |
| Scentsmith Perfumery | Bergamot Patchouli | 101 Bergamot Patchouli |  |
| Scentsmith Perfumery | Mandarin Amber | 102 Mandarin Amber |  |
| Scentsmith Perfumery | Coriander Bourbon | 107 Coriander Bourbon |  |
| Scentsmith Perfumery | Neroli Sandalwood | 108 Neroli Sandalwood |  |
| Scentsmith Perfumery | Honey Spice | 112 Honey Spice | 2022 |
| Scentsmith Perfumery | Frangipani | 113 Frangipani | 2022 |
| Scentsmith Perfumery | Desert Cactus | 114 Desert Cactus | 2022 |
| Scentsmith Perfumery | Pink Pepper Leather | 201 Pink Pepper Leather | 2014 |
| Scentsmith Perfumery | Lavandin Sandalwood | 203 Lavandin Sandalwood |  |
| Scentsmith Perfumery | Saffron Oud | 204 Saffron Oud |  |
| Scentsmith Perfumery | Orange Cardamom | 205 Orange Cardamom |  |
| Scentsmith Perfumery | Grapefruit Amber | 206 Grapefruit Amber |  |
| Scentsmith Perfumery | Nutmeg Cedar | 207 Nutmeg Cedar |  |
| Scentsmith Perfumery | Lemon Moss | 208 Lemon Moss |  |
| Scentsmith Perfumery | Aqua | 210 Aqua | 2022 |
| ScentStory | ScentStory | 24 | 2009 |
| ScentStory | Elixir Ambrosia | 24 Elixir Ambrosia | 2017 |
| ScentStory | Elixir Azur | 24 Elixir Azur | 2017 |
| ScentStory | Elixir Gold | 24 Elixir Gold | 2015 |
| ScentStory | Elixir Neroli | 24 Elixir Neroli | 2017 |
| ScentStory | Elixir Platinum | 24 Elixir Platinum | 2015 |
| ScentStory | Elixir Rise of the Superb | 24 Elixir Rise of the Superb |  |
| ScentStory | Elixir Sea of Tranquility | 24 Elixir Sea of Tranquility | 2019 |
| ScentStory | Go Dark | 24 Go Dark | 2012 |
| ScentStory | Gold | 24 Gold | 2010 |
| ScentStory | Gold Oud Edition | 24 Gold Oud Edition | 2013 |
| ScentStory | Ice Gold | 24 Ice Gold | 2016 |
| ScentStory | Live Another Day The Mentalist Silver | 24 Live Another Day The Mentalist Silver |  |
| ScentStory | Live Another Night The Mentalist Gold | 24 Live Another Night The Mentalist Gold |  |
| ScentStory | Platinum | 24 Platinum |  |
| ScentStory | Platinum Oud Edition | 24 Platinum Oud Edition | 2013 |
| Schlossparfumerie Wolff & Sohn Stuttgart | Rue Du Roi | 35 Rue Du Roi | 2002 |
| Sean John | AM | 3AM | 2015 |
| Siam 1928 | Siam 1928 | 5028 | 2022 |
| Sixteen92 | Cemetery Lane | 0001 Cemetery Lane | 2020 |
| Smell Bent | Smell Bent | 2010 | 2009 |
| Soivohle | Billion Astronauts | 8 Billion Astronauts | 2020 |
| Sonia Rykiel | ᵉ Sens Septième Sens | 7ᵉ Sens Septième Sens | 1979 |
| Sonia Rykiel | ᵉ Sens Septième Sens | 7ᵉ Sens Septième Sens | 1979 |
| Sorcellerie Apothecary | AM in Lafayette | 2 AM in Lafayette |  |
| Sorcellerie Apothecary | AM in Lafayette | 2 AM in Lafayette |  |
| Street Looks | Pack | 6 Pack |  |
| Stéphane Humbert Lucas | Generation Man | 2022 Generation Man | 2013 |
| Stéphane Humbert Lucas | Generation Woman | 2022 Generation Woman | 2013 |
| Superz. | Superz. | 1723 |  |
| SweDoft | SweDoft | 565 | 2019 |
| Sweet Anthem | Beginnings | 1948 Beginnings | 2017 |
| Sweet Anthem | Revolution | 1969 Revolution | 2017 |
| Sweet Anthem | Hope | 2020 Hope | 2017 |
| The Dua Brand | and Only | 1 and Only |  |
| The Dua Brand | and Only Poseidon | 1 and Only Poseidon |  |
| The Dua Brand | Shades of Gaiac | 10 Shades of Gaiac | 2020 |
| The Dua Brand | Grand | 100 Grand |  |
| The Dua Brand | Shades of Bigarade | 18 Shades of Bigarade | 2020 |
| The Dua Brand | Shades of Baie | 19 Shades of Baie | 2020 |
| The Dua Brand | Shades of Benzoin | 19 Shades of Benzoin | 2018 |
| The Dua Brand | Shades of Bergamot | 22 Shades of Bergamot | 2017 |
| The Dua Brand | Shades of Dolce Solaris | 22 Shades of Dolce Solaris |  |
| The Dua Brand | Shades of Everest | 22 Shades of Everest | 2020 |
| The Fragrance Kitchen | The Fragrance Kitchen | 1 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 10 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 11 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 12 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 13 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 14 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 15 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 16 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 17 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 18 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 19 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 2 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 20 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 21 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 22 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 23 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 24 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 25 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 26 | 2012 |
| The Fragrance Kitchen | The Fragrance Kitchen | 27 | 2012 |
| The Rising Phoenix Perfumery | Ngapali | 2018 Ngapali |  |
| The Rising Phoenix Perfumery | T-A-O 1 | 2018 T-A-O 1 |  |
| The Rising Phoenix Perfumery | Zero to Fifty | 2018 Zero to Fifty |  |
| The Rising Phoenix Perfumery | Trashigang Dzong | 2019 Trashigang Dzong |  |
| The Rising Phoenix Perfumery | Agartala Wardi | 2020 Agartala Wardi | 2024 |
| The Rising Phoenix Perfumery | Mentarang Kodo | 2023 Mentarang Kodo | 2024 |
| The Rising Phoenix Perfumery | Kings 2022 | 3 Kings 2022 | 2023 |
| The Rising Phoenix Perfumery | Emperors 2022 | 4 Emperors 2022 | 2023 |
| The Strange South | Witches in a Fir Tree Three Witches in a Fir Tree | 3 Witches in a Fir Tree Three Witches in a Fir Tree | 2018 |
| The Unleashed Apothecary | Ailes | 600 Ailes | 2022 |
| Theodoros Kalotinis | Theodoros Kalotinis | 1989 | 2016 |
| Tijon | Tijon | 2.0 |  |
| Tijon | Tijon | 3.0 |  |
| Tonatto | Tonatto | 24.8 | 2000 |
| Tous | The Origin | 1920 The Origin | 2017 |
| Tous | The Origin | 1920 The Origin | 2020 |
| Tru Fragrance | Seconds by PBR | 8 Seconds by PBR |  |
| TSVGA | TSVGA | 33 | 2024 |
| UerMi | 's Mood | 70's Mood | 2023 |
| Universo Garden Angels | Arcángeles - Chamuel | 7 Arcángeles - Chamuel |  |
| Universo Garden Angels | Arcángeles - Gabriel | 7 Arcángeles - Gabriel |  |
| Universo Garden Angels | Arcángeles - Jofiel | 7 Arcángeles - Jofiel |  |
| Uroda | for Men | 880 for Men |  |
| Van Cleef & Arpels | Vendôme | 22 Vendôme | 2022 |
| Vertus | Vertus | 1001 | 2015 |
| Vilhelm Parfumerie | th & Bloom Harlem Bloom | 125th & Bloom Harlem Bloom | 2017 |
| Viridis Profumi | Ambre Roxanne | 01 Ambre Roxanne |  |
| Viridis Profumi | Silver | 03 Silver |  |
| Viridis Profumi | Ambretta | 04 Ambretta |  |
| Viridis Profumi | Iris e Benzoino | 08 Iris e Benzoino |  |
| Virtualbrands | ,000,000 Man | 1,000,000 Man |  |
| W.Dressroom | Coco.Conut | 02 Coco.Conut |  |
| W.Dressroom | Baby Green Tea | 03 Baby Green Tea |  |
| W.Dressroom | Gogo Mango | 09 Gogo Mango |  |
| W.Dressroom | October Woody | 10 October Woody |  |
| W.Dressroom | White Soap | 11 White Soap |  |
| W.Dressroom | Very Berry | 12 Very Berry |  |
| W.Dressroom | Velvet Powder | 13 Velvet Powder |  |
| W.Dressroom | Lemon & Lime | 14 Lemon & Lime |  |
| W.Dressroom | Havana, Glass Of Vanilla Cocktail On The Beach at 4 pm | 17 Havana, Glass Of Vanilla Cocktail On The Beach at 4 pm |  |
| W.Dressroom | Gentleman Code | 18 Gentleman Code |  |
| W.Dressroom | White Lilly | 19 White Lilly |  |
| W.Dressroom | Hazelnut in Chocolate | 214 Hazelnut in Chocolate |  |
| W.Dressroom | Herb Woody | 26 Herb Woody |  |
| W.Dressroom | White Musk | 30 White Musk |  |
| W.Dressroom | Strawberry in Cream | 314 Strawberry in Cream |  |
| W.Dressroom | Copenhagen, Romantic Night-Walk With Your Loved Ones at 7 pm | 32 Copenhagen, Romantic Night-Walk With Your Loved Ones at 7 pm |  |
| W.Dressroom | New York, Wake Up Late On Sunday Morning at 11 am | 33 New York, Wake Up Late On Sunday Morning at 11 am |  |
| W.Dressroom | Always Happy | 34 Always Happy |  |
| W.Dressroom | Green Earth | 35 Green Earth |  |
| W.Dressroom | Chich Amber | 40 Chich Amber |  |
| Warrior Apothecary | Tarantism | 14 Tarantism |  |
| Warrior Apothecary | Opia | 16 Opia |  |
| Wild Veil Perfume | Hindsight | 2020 Hindsight |  |
| Wild Veil Perfume | Beggars | 3 Beggars |  |
| Xerjoff | Polo | 1862 Polo | 2014 |
| Xerjoff | XerJoff | 1986 | 2020 |
| Xerjoff | Knots | 40 Knots | 2012 |
| Xerjoff | Nœuds | 40 Nœuds | 2022 |
| Xerjoff | XerJoff | 400 | 2018 |
| Yardley | Yardley | 1770 | 1999 |
| Yardley | for Her | 250 for Her | 2020 |
| Yardley | for Him | 250 for Him | 2020 |
| Yardley | Active | 442 Active |  |
| Yves Rocher | et une Folies | 2000 et une Folies | 1999 |
| Yves Rocher | ᵉ Jour | 8ᵉ Jour | 1991 |
| Yves Rocher | ᵉ Jour | 8ᵉ Jour | 1991 |
| Zaharoff | nd Soul | 2nd Soul | 2022 |
| Zara | Magic Onsen | 01 Magic Onsen | 2016 |
| Zara | Crispy Gardenia | 02 Crispy Gardenia | 2022 |
| Zara | Sweet Vanilla | 02 Sweet Vanilla | 2017 |
| Zara | Caipirissima | 03 Caipirissima | 2017 |
| Zara | Pure Selection | 04 Pure Selection | 2017 |
| Zara | Zara | 10.0 | 2019 |
| Zara | Zara | 11.0 |  |
| Zara | , Nanjing West Rd Shanghái | 1193, Nanjing West Rd Shanghái |  |
| Zara | :00 AM Sunday Morning | 12:00 AM Sunday Morning |  |
| Zara | °53′21″N 87°05′19″E | 27°53′21″N 87°05′19″E |  |
| Zara | °35′46″N 83°49′13″E | 28°35′46″N 83°49′13″E |  |
| Zara | Lincoln Road Miami Beach Florida | 420 Lincoln Road Miami Beach Florida | 2019 |
| Zara | Blue | 430 Blue |  |
| Zara | °58′35″N 7°39′32″E | 45°58′35″N 7°39′32″E |  |
| Zara | MBR0X | 4MBR0X | 2018 |
| Zara | MBR0X1D3 AMBR0X1D3 | 4MBR0X1D3 AMBR0X1D3 | 2019 |
| Zara | Green | 527 Green | 2022 |
| Zara | , Collins Avenue Miami | 590, Collins Avenue Miami | 2014 |
| Zara | Zara | 6.0 | 2018 |
| Zara | , Hollywood Boulevard Los Angeles | 6902, Hollywood Boulevard Los Angeles | 2014 |
| Zara | Zara | 7.0 | 2015 |
| Zara | Summer | 8.0 Summer | 2020 |
| Zara | Black | 800 Black |  |
| Zara | Zara | 9.0 | 2015 |
| Zara | :00 PM Friday Night | 9:00 PM Friday Night |  |
| Zielinski & Rozen | Zielinski & Rozen | 22 | 2019 |
| Zielinski & Rozen | Zielinski & Rozen | 717 | 2019 |

## Left unchanged on purpose (113 CSV rows)

These rows have a `Number` but nothing confirms where it belongs: the slug doesn't start with it, the slug adds a year, or the number is a bare `"N."` with nothing after the dot. Some may not be in the catalog at all (rows without details are dropped). To fix one, add its URL path to `NAME_OVERRIDES`.

| House | Number | CSV name | URL path |
|---|---|---|---|
| CB I Hate Perfume | 047 | Beautiful Launderette | CB_I_Hate_Perfume/Beautiful_Launderette |
| CB I Hate Perfume | 101 | At The Beach 1966 | CB_I_Hate_Perfume/At_The_Beach_1966 |
| CB I Hate Perfume | 103 | Memory of Kindness | CB_I_Hate_Perfume/Memory_of_Kindness |
| CB I Hate Perfume | 105 | I am a Dandelion | CB_I_Hate_Perfume/I_am_a_Dandelion |
| CB I Hate Perfume | 124 | White Ginger Flower | CB_I_Hate_Perfume/White_Ginger |
| CB I Hate Perfume | 201 | CB93 | CB_I_Hate_Perfume/CB93 |
| CB I Hate Perfume | 202 | Patchouli Empire | CB_I_Hate_Perfume/Patchouli_EMPIRE |
| CB I Hate Perfume | 203 | Violet Empire | CB_I_Hate_Perfume/Violet_EMPIRE |
| CB I Hate Perfume | 204 | Tea/Rose | CB_I_Hate_Perfume/Tea_Rose |
| CB I Hate Perfume | 205 | 7 Billion Hearts | CB_I_Hate_Perfume/7_Billion_Hearts |
| Marcoccia / Officine del Profumo | . | ..A Sud del Mondo | Marcoccia/__A_Sud_del_Mondo |
| Humphrey's Handmade | . | Humphrey's Handmade | Humphreys_Handmade/_45 |
| Rasasi | . | Somow Al Rasasi - Lamaan Lavender Oud | Rasasi/somow-al-rasasi-lamaan-lavender-oud |
| Oriflame | . | SE Swedish Experience - Blazing Warmth | Oriflame/se-swedish-experience-blazing-warmth |
| Oriflame | . | SE Swedish Experience - Wild Hearts | Oriflame/se-swedish-experience-wild-hearts |
| ann fragrance | 01. | Honey Flash | ann-fragrance/01-honey-flash |
| ann fragrance | 02. | More Than Rose | ann-fragrance/02-more-than-rose |
| Pierre Guillaume | 04 | Musc Maori | Pierre_Guillaume/Musc_Maori_No_04 |
| ann fragrance | 04. | Fennel Herb | ann-fragrance/04-fennel-herb |
| Pierre Guillaume | 05 | L'Eau de Circé | Pierre_Guillaume/L_Eau_de_Circe_No_05 |
| ann fragrance | 05. | Flower Shower | ann-fragrance/05-flower-shower |
| Banana Republic | 06 | Black Platinum | Banana_Republic/Icon__06_Black_Platinum |
| Pierre Guillaume | 06 | L'Eau Rare Matale | Pierre_Guillaume/L_Eau_Rare_Matale_No_06 |
| Frau Tonis Parfum | 06 | Notre Temps | Frau_Tonis_Parfum/No_06_Notre_Temps |
| ann fragrance | 06. | The Royal | ann-fragrance/06-the-royal |
| Pierre Guillaume | 07 | Cologne Grand Siècle | Pierre_Guillaume/Cologne_Grand_Siecle_No_7 |
| ann fragrance | 07. | Floral Drops | ann-fragrance/07-floral-drops |
| Pierre Guillaume | 08 | Intrigant Patchouli | Pierre_Guillaume/Intrigant_Patchouli_No_08 |
| ann fragrance | 08. | Blue Rose Blue | ann-fragrance/08-blue-rose-blue |
| Pierre Guillaume | 09 | Yuzu Ab Irato | Pierre_Guillaume/Yuzu_Ab_Irato_No_09 |
| ann fragrance | 09. | Citrus Blues | ann-fragrance/09-citrus-blues |
| Dolce & Gabbana | 1 | Le Bateleur | Dolce_Gabbana/DG_Anthology_Le_Bateleur_1 |
| Ormonde Jayne | 1. | Qi Intensivo | Ormonde_Jayne/1_Qi_Intensivo |
| Ormonde Jayne | 1. | Qi Parfum | Ormonde_Jayne/1_Qi_Parfum |
| Pierre Guillaume | 10 | Aomassaï | Pierre_Guillaume/Aomassai_No_10 |
| Dolce & Gabbana | 10 | La Roue de La Fortune | Dolce_Gabbana/DG_Anthology_La_Roue_de_La_Fortune_10 |
| ann fragrance | 10. | Cutie Veil | ann-fragrance/10-cutie-veil |
| Pierre Guillaume | 10. | Bouquet Massaï | Pierre_Guillaume/Bouquet_Massai_No_10_1 |
| SweDoft | 1000 | '1 Nights | swedoft/1000-1-nights |
| Pierre Guillaume | 11 | Harmatan Noir | Pierre_Guillaume/Harmatan_Noir_No_11 |
| ann fragrance | 11. | Petit | ann-fragrance/11-petit |
| Pierre Guillaume | 11. | Indian Wood | Pierre_Guillaume/Indian_Wood_No_11_1 |
| Pierre Guillaume | 12 | Hyperessence Matale | Pierre_Guillaume/Hyperessence_Matale_No_12 |
| ann fragrance | 12. | Noble Orchid | ann-fragrance/12-noble-orchid |
| Black Phoenix Alchemy Lab | 13 | (V.2) | Black_Phoenix_Alchemy_Lab/13-2020-v-2 |
| Black Phoenix Alchemy Lab | 13 | Black Phoenix Alchemy Lab | Black_Phoenix_Alchemy_Lab/13-2020 |
| Pierre Guillaume | 13 | Brûlure de Rose | Pierre_Guillaume/Brulure_de_Rose_No_13 |
| ann fragrance | 13. | Fleur Tiara | ann-fragrance/13-fleur-tiara |
| Pierre Guillaume | 14 | Iris Oriental Iris Taizo | Pierre_Guillaume/Iris_Oriental_Iris_Taizo_No_14 |
| ann fragrance | 14. | Midnight Osmanthus | ann-fragrance/14-midnight-osmanthus |
| Pierre Guillaume | 15 | Ilang Ivohibe | Pierre_Guillaume/Ilang_Ivohibe_No_15 |
| Pierre Guillaume | 16 | Jardins de Kérylos | Pierre_Guillaume/Jardins_de_Kerylos_No_16 |
| ann fragrance | 16. | The Savon | ann-fragrance/16-the-savon |
| Pierre Guillaume | 16. | Bois Naufragé | Pierre_Guillaume/Parfumerie_Generale__16_1_Bois_Naufrage |
| Banana Republic | 17 | Oud Mosaic | Banana_Republic/Icon__17_Oud_Mosaic |
| Pierre Guillaume | 17 | Tubéreuse Couture | Pierre_Guillaume/Tubereuse_Couture_No_17 |
| ann fragrance | 17. | Beloved Jasmin | ann-fragrance/17-beloved-jasmin |
| Pierre Guillaume | 18 | Cadjméré | Pierre_Guillaume/Cadjmere_No_18 |
| Perry Ellis | 18 | for Men | Perry_Ellis/Perry_Ellis_18_Man |
| Perry Ellis | 18 | for Women | Perry_Ellis/Perry_Ellis_18_Woman |
| L'Artisan Parfumeur | 18 | Glacialis Terra | LArtisan_Parfumeur/Natura_Fabularis__18_Glacialis_Terra |
| Dolce & Gabbana | 18 | La Lune | Dolce_Gabbana/DG_Anthology_La_Lune_18 |
| ann fragrance | 18. | Fresh Aqua | ann-fragrance/18-fresh-aqua |
| Pierre Guillaume | 19 | Louanges Profanes | Pierre_Guillaume/Louanges_Profanes_No_19 |
| ann fragrance | 19. | Leilion | ann-fragrance/19-leilion |
| Pierre Guillaume | 19. | Néroli ad Astra | Pierre_Guillaume/Parfumerie_Generale__19_1_Neroli_ad_Astra |
| American Eagle | 1977 | American Eagle | American_Eagle/AEO_1977 |
| Luciano Soprani | 2 | Luciano Soprani | Luciano_Soprani/Two |
| Rancé 1795 | 2 | Rancé | Rance_1795/Collection_Classique_2_Rance |
| L'Artisan Parfumeur | 2 | Violaceum | LArtisan_Parfumeur/Natura_Fabularis__2_Violaceum |
| Ormonde Jayne | 2. | Nawab of Oudh Intensivo | Ormonde_Jayne/2_Nawab_of_Oudh_Intensivo |
| Ormonde Jayne | 2. | Nawab of Oudh Parfum | Ormonde_Jayne/2_Nawab_of_Oudh |
| Pierre Guillaume | 20 | L'Eau Guerrière | Pierre_Guillaume/L_Eau_Guerriere_No_20 |
| ann fragrance | 20. | No Gender | ann-fragrance/20-no-gender |
| M. Asam | 2009 | M. Asam | M__Asam/Geburtstag_2009 |
| Costume National | 21 | Costume National | Costume_National/Costume_National_21 |
| Pierre Guillaume | 21 | Felanilla | Pierre_Guillaume/Felanilla_No_21 |
| ann fragrance | 21. | Garden Air | ann-fragrance/21-garden-air |
| Pierre Guillaume | 22 | Djhenné | Pierre_Guillaume/Djhenne_No_22 |
| ann fragrance | 22. | Innocent Flower | ann-fragrance/22-innocent-flower |
| Le Galion | 222 | Le Galion | Le_Galion/222_2014 |
| Pierre Guillaume | 23 | Drama Nuuï | Pierre_Guillaume/Drama_Nuui_No_23 |
| Atkinsons | 24 | Old Bond Street Limited Edition 2015 | Atkinsons/The_Emblematic_Collection__24_Old_Bond_Street_Limited_Edition |
| Atkinsons | 24 | Old Bond Street Limited Edition 2016 | Atkinsons/The_Emblematic_Collection__24_Old_Bond_Street_Limited_Edition_2016 |
| Pierre Guillaume | 24 | Papyrus de Ciane | Pierre_Guillaume/Papyrus_de_Ciane_No_24 |
| Pierre Guillaume | 25 | Indochine | Pierre_Guillaume/Indochine_No_25 |
| Pierre Guillaume | 26 | Isparta | Pierre_Guillaume/Isparta_No_26 |
| L'Artisan Parfumeur | 26 | Tenebrae | LArtisan_Parfumeur/Natura_Fabularis__26_Tenebrae |
| Adidas | 3 | Extreme Man | Adidas/Adidas_3_Extreme_Man |
| Adidas | 3 | Extreme Woman | Adidas/Adidas_3_Extreme_Woman |
| Adidas | 3 | Fr0°zen | Adidas/Adidas_3_Frozen |
| Adidas | 3 | Man | Adidas/Adidas_3_Man |
| Adidas | 3 | Woman | Adidas/Adidas_3_Woman |
| Ormonde Jayne | 3. | Tsarina Intensivo | Ormonde_Jayne/3_Tsarina_Intensivo |
| Ormonde Jayne | 3. | Tsarina Parfum | Ormonde_Jayne/3_Tsarina |
| L'Artisan Parfumeur | 32 | Venenum | LArtisan_Parfumeur/Natura_Fabularis__32_Venenum |
| Ormonde Jayne | 4. | Montabaco Intensivo | Ormonde_Jayne/4_Montabaco_Intensivo |
| Ormonde Jayne | 4. | Montabaco Ormonde Jayne 2012 Parfum | Ormonde_Jayne/4_Montabaco |
| Pierre Guillaume | 4. | Le Musc & La Peau | Pierre_Guillaume/Le_Musc__La_Peau_No_4_1 |
| Pierre Guillaume | 5. | Suede Osmanthe | Pierre_Guillaume/Parfumerie_Generale__5_1_Suede_Osmanthe |
| Dolce & Gabbana | 6 | L'Amoureux | Dolce_Gabbana/DG_Anthology_L_Amoureaux_6 |
| Pierre Guillaume | 6. | Vétiver Matale | Pierre_Guillaume/Vetiver_Matale_No_6_1 |
| L'Artisan Parfumeur | 60 | Mirabilis | LArtisan_Parfumeur/Natura_Fabularis__60_Mirabilis |
| Frau Tonis Parfum | 63 | Titano Man | Frau_Tonis_Parfum/No_63_Titano_Man |
| Blend Oud | 7 | Moons | Blend_Oud/Blend_Oud__7_Moons |
| Pierre Guillaume | 7. | Grand Siècle Intense | Pierre_Guillaume/Grand_Siecle_Intense_No_7_1 |
| Frau Tonis Parfum | 74 | Laguna | Frau_Tonis_Parfum/No_74_Laguna |
| Banana Republic | 78 | Vintage Green | Banana_Republic/Icon__78_Vintage_Green |
| Pierre Guillaume | 8. | L'Ombre Fauve | Pierre_Guillaume/Parfumerie_Generale__8_1_L_Ombre_Fauve |
| Banana Republic | 83 | Leather Reserve | Banana_Republic/Icon__83_Leather_Reserve |
| L'Artisan Parfumeur | 9 | Arcana Rosa | LArtisan_Parfumeur/Natura_Fabularis__9_Arcana_Rosa |
| Pierre Guillaume | 9. | Komorebi | Pierre_Guillaume/Parfumerie_Generale__9_1_Komorebi |
| Banana Republic | 90 | Pure White | Banana_Republic/Icon__90_Pure_White |
