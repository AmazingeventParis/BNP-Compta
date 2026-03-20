const RULES = [
  {
    category: 'Alimentation',
    color: '#4CAF50',
    keywords: ['carrefour', 'monoprix', 'franprix', 'lidl', 'auchan', 'leclerc', 'picard', 'intermarche', 'casino', 'biocoop', 'naturalia', 'grand frais', 'primeur', 'boucherie', 'marche']
  },
  {
    category: 'Restauration',
    color: '#FF9800',
    keywords: ['restaurant', 'uber eats', 'deliveroo', 'mcdonalds', 'starbucks', 'sushi', 'pizza', 'boulangerie', 'cafe', 'bistro', 'traiteur', 'just eat']
  },
  {
    category: 'Transport',
    color: '#2196F3',
    keywords: ['ratp', 'sncf', 'navigo', 'uber', 'bolt', 'total energies', 'totalenergies', 'shell', 'bp ', 'parking', 'autoroute', 'peage', 'taxi', 'blablacar', 'essence', 'carburant']
  },
  {
    category: 'Logement',
    color: '#9C27B0',
    keywords: ['loyer', 'edf', 'engie', 'veolia', 'eau', 'syndic', 'charges', 'electricite', 'gaz', 'chauffage', 'immobilier']
  },
  {
    category: 'Telecom',
    color: '#00BCD4',
    keywords: ['free mobile', 'free telecom', 'orange', 'sfr', 'bouygues telecom', 'ovh', 'amazon web', 'google cloud', 'apple.com', 'internet', 'fibre']
  },
  {
    category: 'Sante',
    color: '#E91E63',
    keywords: ['pharmacie', 'doctolib', 'mutuelle', 'cpam', 'medecin', 'dentiste', 'optique', 'hopital', 'laboratoire', 'ameli']
  },
  {
    category: 'Loisirs',
    color: '#FF5722',
    keywords: ['netflix', 'spotify', 'canal+', 'cinema', 'fnac', 'amazon', 'cultura', 'decathlon', 'sport', 'gym', 'fitness']
  },
  {
    category: 'Banque',
    color: '#607D8B',
    keywords: ['frais bancaire', 'commission', 'agios', 'cotisation carte', 'bnp paribas', 'frais de tenue']
  },
  {
    category: 'Salaires',
    color: '#8BC34A',
    keywords: ['salaire', 'paie', 'remuneration', 'bulletin']
  },
  {
    category: 'Revenus',
    color: '#4CAF50',
    keywords: ['virement recu', 'remboursement', 'caf ', 'pole emploi', 'france travail', 'avoir', 'credit']
  },
  {
    category: 'Impots',
    color: '#795548',
    keywords: ['dgfip', 'impot', 'taxe', 'tresor public', 'urssaf', 'tva']
  },
  {
    category: 'Abonnements',
    color: '#673AB7',
    keywords: ['abonnement', 'assurance', 'axa', 'maif', 'macif', 'allianz', 'generali']
  },
  {
    category: 'Achats',
    color: '#F44336',
    keywords: ['amazon', 'cdiscount', 'aliexpress', 'wish', 'zalando', 'h&m', 'zara', 'ikea', 'leroy merlin', 'castorama', 'darty', 'boulanger']
  }
];

function categorize(description) {
  if (!description) return 'Autre';
  const lower = description.toLowerCase();
  for (const rule of RULES) {
    for (const keyword of rule.keywords) {
      if (lower.includes(keyword)) {
        return rule.category;
      }
    }
  }
  return 'Autre';
}

function getCategoryColor(category) {
  const rule = RULES.find(r => r.category === category);
  return rule ? rule.color : '#9E9E9E';
}

module.exports = { RULES, categorize, getCategoryColor };
