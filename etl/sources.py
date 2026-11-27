"""Open-data sources used by the project.

All purchase-invoice data is published on avoindata.suomi.fi (CKAN) under
CC BY 4.0 unless noted. Award notices come from the TED API (EU Publications
Office, reusable under the EU legal notice).
"""

CKAN = "https://avoindata.suomi.fi/data/api/3/action"

# Buyer organisation -> CKAN datasets holding its purchase invoices.
# Each dataset may contain several yearly resources.
INVOICE_DATASETS = {
    "Oulun kaupunki": ["oulun-kaupungin-ostolaskut_"],
    "Limingan kunta": [
        "limingan-kunnan-ostolaskut-2022",
        "limingan-kunnan-ostolaskut-2023",
        "limingan-kunnan-ostolaskut-2024",
        "limingan-kunnan-ostolaskut-2025",
    ],
    "Iin kunta": ["iin-kunnan-ostolaskudata-2025"],
}

# Years we build the graph for (the Yle/Kaleva "ohiostot" cover 2022-2024).
YEARS = [2022, 2023, 2024, 2025]

# Tutkihankintoja.fi (Hansel / Valtiokonttori) combined dataset; we keep only
# the Pohjois-Pohjanmaan hyvinvointialue rows.
TUTKIHANKINTOJA_DATASET = "tutkihankintoja-data"
TUTKIHANKINTOJA_BUYER = "Pohjois-Pohjanmaan hyvinvointialue"

TED_SEARCH = "https://api.ted.europa.eu/v3/notices/search"
TED_BUYERS = ["Oulun kaupunki", "Limingan kunta", "Iin kunta",
              "Pohjois-Pohjanmaan hyvinvointialue"]
