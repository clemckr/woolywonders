# Catalog and Directory as separate tables sharing one base model

Catalogs (`catalogs`, `catalog_yarns`, `catalog_colorways`) and each user's Directory (`brands`, `yarns`, `colorways`) are separate tables, even though they describe the same things with the same properties. The Catalog is shared and only written by scripts. A user's Brand, Yarn or Colorway is private and editable, and it outlives the Catalog entry it was imported from. One set of tables with an owner column would need copy-on-write on every edit and "mine or public" checks on every query. Instead, the properties are defined once in `core` as a base model that both sides extend. Each user row keeps a link to the Catalog row it came from: one Brand per Catalog, one Yarn per Catalog Yarn, one Colorway per Catalog Colorway.

## Consequences

- Import copies the properties and notes, so the user can edit them freely. Photos are not copied. They belong to the Catalog and are shown through the link until the user adds their own, so imports cost no photo quota. If a Catalog entry is removed, the user's copy keeps its properties and notes but loses the Catalog's photos.
- Importing again never overwrites the user's edits. It only adds the Colorways that are missing.
