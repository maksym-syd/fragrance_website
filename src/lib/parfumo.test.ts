import { describe, expect, it } from 'vitest';
import {
  cleanPerfumers, cleanRows, dedupeRows, isUseful, mapConcentration, parseCsv, popularity, repairName, slugDigits, stripNameNoise,
} from '../../scripts/lib/parfumo';

const HEADER = 'Number,Name,Brand,Release_Year,Concentration,Rating_Value,Rating_Count,Main_Accords,Top_Notes,Middle_Notes,Base_Notes,Perfumers,URL';
const row = (fields: Partial<Record<string, string>>) => {
  const order = HEADER.split(',');
  return order.map((c) => {
    const v = fields[c] ?? 'NA';
    return /[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  }).join(',');
};
const clean = (...rows: string[]) => cleanRows([HEADER, ...rows].join('\n'));

describe('parseCsv', () => {
  it('handles quotes, commas and doubled quotes', () => {
    expect(parseCsv('a,"b, c","d ""e"""\n1,2,3\n')).toEqual([['a', 'b, c', 'd "e"'], ['1', '2', '3']]);
  });
});

describe('stripNameNoise', () => {
  it('removes brand, year and concentration', () => {
    expect(stripNameNoise('Mojave Ghost Byredo 2014 Eau de Parfum', 'Byredo', 'Eau de Parfum')).toBe('Mojave Ghost');
    expect(stripNameNoise('Mojave Ghost Byredo Huile Parfum', 'Byredo', 'Huile Parfum')).toBe('Mojave Ghost');
  });

  it('handles a brand with an alias', () => {
    expect(stripNameNoise('Amber Al Haramain / الحرمين 2019 Perfume Oil', 'Al Haramain / الحرمين', 'Perfume Oil')).toBe('Amber');
  });

  it('leaves names alone when the row has no concentration', () => {
    expect(stripNameNoise('On Ice 2004', 'Carolina Herrera', '')).toBe('On Ice 2004');
    expect(stripNameNoise('Aria Missoni', 'Missoni', '')).toBe('Aria Missoni');
  });
});

describe('mapConcentration', () => {
  it('maps to the four values the database allows, and nothing else', () => {
    expect(mapConcentration('Eau de Toilette')).toBe('EDT');
    expect(mapConcentration('Eau de Parfum Intense')).toBe('EDP');
    expect(mapConcentration('Extrait de Parfum')).toBe('Extrait');
    expect(mapConcentration('Parfum')).toBe('Parfum');
    expect(mapConcentration('Eau de Cologne')).toBeNull();
    expect(mapConcentration('Perfume Oil')).toBeNull();
  });
});

describe('cleanPerfumers', () => {
  it('drops companies and role labels', () => {
    expect(cleanPerfumers('Sonia Constant, Givaudan')).toEqual(['Sonia Constant']);
    expect(cleanPerfumers('IFF (International Flavors & Fragrances)')).toEqual([]);
    expect(cleanPerfumers('Claire Baxter Brand owner, Perfume maker')).toEqual(['Claire Baxter']);
    expect(cleanPerfumers('Brand owner [Libertine Fragrance]')).toEqual([]);
  });

  it('keeps one name per person', () => {
    expect(cleanPerfumers('Valery Sokolov / Валерий Соколов')).toEqual(['Valery Sokolov']);
    expect(cleanPerfumers('Emma Vincent (née Dick)')).toEqual(['Emma Vincent']);
    expect(cleanPerfumers('Joseph DeLapp a.k.a. JK DeLapp Perfume maker')).toEqual(['Joseph DeLapp']);
  });
});

describe('repairName', () => {
  const P = 'https://www.parfumo.com/Perfumes/';

  it('reads the number a slug starts with', () => {
    expect(slugDigits(`${P}Hermes/24_Faubourg_Eau_de_Soleil`)).toBe('24');
    expect(slugDigits(`${P}Lush/4-20pm`)).toBe('420');
    expect(slugDigits(`${P}Hermes/Terre_d_Hermes`)).toBe('');
  });

  it('puts back numbers the source moved into its Number column', () => {
    expect(repairName(', Faubourg', '24', `${P}Hermes/24_Faubourg_Hermes_1995_Eau_de_Parfum`)).toBe('24, Faubourg');
    expect(repairName(': Contemporary', '150', `${P}Clive_Christian/150-contemporary`)).toBe('150: Contemporary');
    expect(repairName(',000 Lilies', '1', `${P}DSH_Perfumes/1000_Lilies`)).toBe('1,000 Lilies');
    expect(repairName(',7738', '0', `${P}Bogue/07738`)).toBe('0,7738');
    expect(repairName(':00 PM Friday Night', '9', `${P}Zara/900_PM_Friday_Night`)).toBe('9:00 PM Friday Night');
    expect(repairName('Million Lucky', '1', `${P}Paco_Rabanne/1_Million_Lucky`)).toBe('1 Million Lucky');
    expect(repairName('Acacia', '1872', `${P}Clive_Christian/1872_Acacia`)).toBe('1872 Acacia');
  });

  it('recovers digits the Number column cut short, from the slug', () => {
    expect(repairName('Spicematic', '11.', `${P}Pierre_Guillaume/11-2-spicematic`)).toBe('11.2 Spicematic');
    expect(repairName('Sport Water', '9.', `${P}Mercadona/9_60_Sport_Water`)).toBe('9.60 Sport Water');
  });

  it('joins the way the name and slug show', () => {
    expect(repairName('th Avenue Nights', '5', `${P}Elizabeth_Arden/5th_Avenue_Nights`)).toBe('5th Avenue Nights');
    expect(repairName('° for Men', '41', `${P}Jequiti/41-for-men`)).toBe('41° for Men');
    expect(repairName('MBR0X', '4', `${P}Zara/4mbr0x`)).toBe('4MBR0X');
    expect(repairName('«H»', '129', `${P}Le_Re_Noir/129_H`)).toBe('129 «H»');
    expect(repairName('Bogue', '10', `${P}Bogue/10`, 'Bogue')).toBe('10');
  });

  it('takes manual overrides where the slug cannot settle it', () => {
    expect(repairName('Man Loewe 2016 Eau de Parfum', '001', `${P}Loewe/Loewe_001_Man`)).toBe('001 Man Loewe 2016 Eau de Parfum');
    expect(repairName('Le Galion', '222', `${P}Le_Galion/222-1932`, 'Le Galion')).toBe('222');
  });

  it('leaves names alone without evidence', () => {
    // No Number column: the source never stripped anything.
    expect(repairName('Terre', 'NA', `${P}Hermes/24_Terre`)).toBe('Terre');
    expect(repairName("$967 On Room Service", '', `${P}Sixteen92/967-on-room-service`)).toBe('$967 On Room Service');
    // The slug's number isn't the one in the Number column.
    expect(repairName('7 Billion Hearts', '205', `${P}CB_I_Hate_Perfume/7_Billion_Hearts`)).toBe('7 Billion Hearts');
    // The slug has no number and the name looks whole.
    expect(repairName('Musc Maori', '04', `${P}Pierre_Guillaume/Musc_Maori_No_04`)).toBe('Musc Maori');
    // "1." with nothing after the dot in the slug: can't tell what the number was.
    expect(repairName('Qi Intensivo', '1.', `${P}Ormonde_Jayne/1_Qi_Intensivo`)).toBe('Qi Intensivo');
    // Non-digit Number values.
    expect(repairName('..A Sud del Mondo', '.', `${P}Marcoccia/__A_Sud_del_Mondo`)).toBe('..A Sud del Mondo');
  });
});

describe('cleanRows', () => {
  it('repairs names and keeps the old cleaned name as an alias', () => {
    const { rows, stats } = clean(
      row({ Number: '24', Name: ', Faubourg Hermès 1995 Eau de Parfum', Brand: 'Hermès', Concentration: 'Eau de Parfum', URL: 'https://www.parfumo.com/Perfumes/Hermes/24_Faubourg_Hermes_1995_Eau_de_Parfum' }),
      row({ Number: '1', Name: 'Million', Brand: 'Paco Rabanne', URL: 'https://www.parfumo.com/Perfumes/Paco_Rabanne/1_Million' }),
      row({ Name: 'Sauvage', Brand: 'Dior', URL: 'https://www.parfumo.com/Perfumes/Dior/Sauvage' }),
    );
    expect(rows.map((r) => [r.name, r.aliases])).toEqual([
      ['24, Faubourg', [', Faubourg']],
      ['1 Million', ['Million']],
      ['Sauvage', undefined],
    ]);
    expect(stats.namesRepaired).toBe(2);
  });

  it('recovers the name and concentration, and lowercases tags', () => {
    const { rows } = clean(row({
      Name: 'Mojave Ghost Byredo 2014 Eau de Parfum', Brand: 'Byredo', Release_Year: '2014', Concentration: 'Eau de Parfum',
      Rating_Count: '652', Main_Accords: 'Floral, Woody', Top_Notes: 'Sapote, Ambrette', Perfumers: 'Jérôme Epinette',
    }));
    expect(rows[0]).toMatchObject({
      name: 'Mojave Ghost', brand: 'Byredo', year: 2014, concentration: 'EDP', ratings: 652,
      accords: ['floral', 'woody'], top: ['sapote', 'ambrette'], perfumers: ['Jérôme Epinette'],
    });
  });

  it('recovers concentration from a name tail, but not from titles', () => {
    const { rows } = clean(
      row({ Name: 'Million Parfum', Brand: 'Paco Rabanne' }),
      row({ Name: 'Le Beau Le Parfum', Brand: 'Jean Paul Gaultier' }),
      row({ Name: 'Essence de Parfum', Brand: 'Roja Parfums' }),
    );
    expect(rows.map((r) => r.concentration)).toEqual(['Parfum', null, null]);
  });

  it('drops products that are not fragrances', () => {
    const products = ['After Shave', 'Hair Perfume', 'Body Spray', 'Solid Perfume', 'Lotion Après-Rasage', 'Brume Cheveux', 'Fragrance Mist', 'Parfum Solide', 'Liquid Balm'];
    const { rows, stats } = clean(
      ...products.map((c) => row({ Name: `X Brand 2010 ${c}`, Brand: 'Brand', Concentration: c })),
      row({ Name: 'Afeitar After Shave', Brand: 'Myrurgia' }),
      row({ Name: 'Kept Brand 2010 Perfume Oil', Brand: 'Brand', Concentration: 'Perfume Oil' }),
      row({ Name: 'Morning Mist', Brand: 'Brand' }),
    );
    expect(rows.map((r) => r.name)).toEqual(['Kept', 'Morning Mist']);
    expect(stats.excludedProducts).toBe(products.length + 1);
  });

  it('drops the stray header rows that caused the "Main Accords" junk value', () => {
    const { rows, stats } = clean(row({ Name: 'Name', Brand: 'Brand', Main_Accords: 'Main Accords' }));
    expect(rows).toEqual([]);
    expect(stats.headerRows).toBe(1);
  });

  it('uses the first brand spelling and the agreed house names', () => {
    const { rows } = clean(row({ Name: 'Ajwad اجواد', Brand: 'Lattafa / لطافة' }), row({ Name: 'Erba Pura', Brand: 'XerJoff' }));
    expect(rows.map((r) => [r.name, r.brand])).toEqual([['Ajwad', 'Lattafa'], ['Erba Pura', 'Xerjoff']]);
  });
});

describe('inclusion and ranking', () => {
  const base = { name: 'N', brand: 'B', year: null, concentration: null, ratings: null, accords: [], top: [], heart: [], base: [], perfumers: [], url: '' };

  it('keeps anything with data, even without a rating count', () => {
    expect(isUseful({ ...base, accords: ['fresh'] })).toBe(true);
    expect(isUseful({ ...base, ratings: 3 })).toBe(true);
    expect(isUseful(base)).toBe(false);
  });

  it('does not rank bottles with a lost count below everything', () => {
    expect(popularity({ ...base, accords: ['a', 'b', 'c', 'd', 'e'] })).toBeGreaterThan(popularity({ ...base, ratings: 26 }));
    expect(popularity({ ...base, accords: ['a'] })).toBe(0);
  });

  it('dedupes identical entries, keeping the richer one', () => {
    const rich = { ...base, top: ['rose'] };
    expect(dedupeRows([base, rich, { ...base, year: 2001 }])).toEqual([rich, { ...base, year: 2001 }]);
  });
});
