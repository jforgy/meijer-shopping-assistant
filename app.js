const { useState, useEffect, useMemo } = React;

/**
 * IMPORTANT:
 * This App expects these helpers to exist globally (loaded before app.js),
 * e.g. from stores.js:
 *   - MEIJER_STORES (array, can be blank)
 *   - findStoresByZip(zip, maxResults)
 *   - findStoresByCity(city)
 *   - findStoresByState(state)
 *   - getAllStoresByState()
 *
 * You said you have stores.js locally and it's huge — that's perfect.
 * Leave MEIJER_STORES empty in the shared version; the UI will show "no results" until populated.
 */

// ---------- Utilities ----------
const parseLocation = (ilcPrimary) => {
  if (!ilcPrimary) return null;
  const parts = ilcPrimary.split("-");
  if (parts.length < 3) return null;

  return {
    department: parts[0],
    aisle: Number.parseInt(parts[1], 10),
    section: Number.parseInt(parts[2], 10),
    raw: ilcPrimary,
  };
};

const formatLocation = (location) => {
  if (!location) return "Location not available";
  const aisle = Number.isFinite(location.aisle) ? location.aisle : "?";
  const section = Number.isFinite(location.section) ? location.section : "?";
  return `Zone ${location.department}, Aisle ${aisle}, Section ${section}`;
};

const getUnitPriceNumber = (product) => {
  const customerPrice =
    product?.storeSpecificProductDetails?.productStore?.customerPrice;
  if (typeof customerPrice === "number") return customerPrice;

  const priceText =
    product?.storeSpecificProductDetails?.productStore?.priceText;
  if (typeof priceText === "string") {
    const m = priceText.match(/(\d+(\.\d+)?)/);
    if (m) return Number.parseFloat(m[1]);
  }
  return null;
};
const ROUTE_SORT_OVERRIDES = {
  "207": {
    B: {
      aisleKey: {
        desc: {
          16: -14.9,
          17: -7.9,
        },
      },
      forceSectionOrder: {
        16: "asc", // <-- NEW: aisle 16 always asc
      },
    },
    A: {
      aisleKey: {
        desc: {
          27: -24.9, // <-- NEW: A27 comes after A25 in descending order
        },
        asc: {
            27:24.9,
        }
      },
    },
  },
};
const getSectionOrderForAisle = ({
  storeId,
  department,
  aisle,
  defaultOrder,
}) => {
  const aisleNum = Number.parseInt(aisle, 10);

  const override =
    ROUTE_SORT_OVERRIDES?.[String(storeId)]?.[department]?.forceSectionOrder?.[aisleNum];

  return override || defaultOrder;
};

const getAisleSortKey = ({ storeId, department, aisle, aisleOrder }) => {
  const n = Number.parseInt(aisle, 10);
  const baseAisle = Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;

  // Default keys
  const defaultKey = aisleOrder === "desc" ? -baseAisle : baseAisle;

  // Apply override if present
  const storeOverrides = ROUTE_SORT_OVERRIDES?.[String(storeId)]?.[department];
  const overrideKey =
    storeOverrides?.aisleKey?.[aisleOrder]?.[baseAisle];

  return typeof overrideKey === "number" ? overrideKey : defaultKey;
};

// ---------- GraphQL (matches your original working HTML) ----------
const PRODUCT_SEARCH_QUERY = `
  query ProductSearchQuery(
    $args: SearchArgsInput!
    $filters: [ProductFilterInput!]
    $sort: ProductSortInput
    $context: ProductQueryContextInput!
    $first: Int
    $after: String
    $storeId: Int!
  ) {
    productSearch(args: $args, context: $context, filters: $filters, sort: $sort) {
      __typename
      ... on ProductsResult {
        itemConnection(first: $first, after: $after) {
          items {
            __typename
            ... on ProductExtended {
              productName
              productId
              thumbnailImage { url }
              storeSpecificProductDetails(storeId: $storeId) {
                productStore { customerPrice priceText }
                productStoreInventory { stockStatus ilcPrimary }
              }
            }
          }
        }
      }
    }
  }
`;

function App() {
  const [step, setStep] = useState("store-selection"); // store-selection | item-search | shopping-mode

  // Store search UI (local directory-based)
  const [storeSearchMode, setStoreSearchMode] = useState("zip"); // zip | city | state | all
  const [storeQuery, setStoreQuery] = useState("");
  const [storeState, setStoreState] = useState("IL");
  const [storeResults, setStoreResults] = useState([]);
  const [undoStack, setUndoStack] = useState([]); // stores removed items for undo

  const [selectedStore, setSelectedStore] = useState(null);
  const seqRef = React.useRef(1);

  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState([]);

  // Quantity UI state for search results (keyed by productId)
  const [quantities, setQuantities] = useState({});

  const [groceryList, setGroceryList] = useState([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [deptOrder, setDeptOrder] = useState("asc"); // "asc" = A->Z, "desc" = Z->A

  // For "all stores by state" view
  const storesByState = useMemo(() => {
    try {
      return typeof getAllStoresByState === "function" ? getAllStoresByState() : {};
    } catch {
      return {};
    }
  }, []);

  // ---------- Load / Persist ----------
  useEffect(() => {
    const savedStore = localStorage.getItem("selectedStore");
    const savedList = localStorage.getItem("groceryList");

    if (savedStore) {
      setSelectedStore(JSON.parse(savedStore));
      setStep("item-search");
    }
    if (savedList) {
      setGroceryList(JSON.parse(savedList));
    }
  }, []);
useEffect(() => {
  if (step === "shopping-mode" && groceryList.length === 0) {
    alert("Shopping complete! All items found.");
    setUndoStack([]);
    setStep("item-search");
  }
}, [step, groceryList.length]);

  useEffect(() => {
    if (selectedStore) {
      localStorage.setItem("selectedStore", JSON.stringify(selectedStore));
    }
  }, [selectedStore]);

  useEffect(() => {
    localStorage.setItem("groceryList", JSON.stringify(groceryList));
  }, [groceryList]);

  useEffect(() => {
  if (step === "shopping-mode" && groceryList.length === 0) {
    alert("Shopping complete! All items found.");
    setStep("item-search");
  }
}, [step, groceryList.length]);

  // ---------- Store selection (NOW uses stores.js directory only) ----------
  const hasStoreDirectory =
    typeof MEIJER_STORES !== "undefined" && Array.isArray(MEIJER_STORES);

  const runStoreSearch = () => {
    setError("");

    if (!hasStoreDirectory) {
      setError(
        "stores.js is not loaded. Make sure you include stores.js before app.js."
      );
      return;
    }

    // Handle blank directory gracefully
    if (!MEIJER_STORES.length) {
      setStoreResults([]);
      setError(
        "Store directory is empty (MEIJER_STORES = []). Paste your store array into stores.js."
      );
      return;
    }

    try {
      let results = [];
      const q = (storeQuery || "").trim();

      if (storeSearchMode === "zip") {
        if (!q) {
          setError("Enter a zip code.");
          return;
        }
        if (typeof findStoresByZip !== "function") {
          setError("findStoresByZip(zip) is missing from stores.js.");
          return;
        }
        results = findStoresByZip(q, 15);
      } else if (storeSearchMode === "city") {
        if (!q) {
          setError("Enter a city name.");
          return;
        }
        if (typeof findStoresByCity !== "function") {
          setError("findStoresByCity(city) is missing from stores.js.");
          return;
        }
        results = findStoresByCity(q).slice(0, 25);
      } else if (storeSearchMode === "state") {
        const st = (storeState || "").trim();
        if (!st) {
          setError("Enter a state (e.g., IL).");
          return;
        }
        if (typeof findStoresByState !== "function") {
          setError("findStoresByState(state) is missing from stores.js.");
          return;
        }
        results = findStoresByState(st).slice(0, 50);
      } else if (storeSearchMode === "all") {
        const st = (storeState || "").trim().toUpperCase();
        const list = storesByState?.[st] || [];
        results = list.slice(0, 200);
      }

      setStoreResults(results);

      if (!results.length) {
        setError("No stores found. Try a different search.");
      }
    } catch (e) {
      console.error("Store search error:", e);
      setError("Error searching stores. Check stores.js data shape.");
    }
  };

  const selectStore = (store) => {
    // Normalize store shape from stores.js:
    // store: { id: "207", name: "Normal", address: { street/city/state/zip OR line1/town/... }, phone? }
    const addr = store?.address || {};
    const line1 = addr.line1 || addr.street || "";
    const town = addr.town || addr.city || "";
    const state = addr.region?.isocode || addr.state || "";
    const postalCode = addr.postalCode || addr.zip || "";

    setSelectedStore({
      mfcStoreId: String(store.id),
      name: store.name || `Store #${store.id}`,
      address: {
        line1,
        town,
        region: state ? { isocode: state } : undefined,
        postalCode,
        // keep original raw fields if present
        ...addr,
      },
      phone: store.phone || "",
    });

    setStep("item-search");
    setError("");
  };

  // ---------- Product search ----------
  const searchProducts = async () => {
    if (!searchTerm.trim()) return;
    if (!selectedStore?.mfcStoreId) {
      setError("Please select a store first.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const storeIdNum = Number.parseInt(selectedStore.mfcStoreId, 10);
      const response = await fetch("https://digital.meijer.com/graphql/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: PRODUCT_SEARCH_QUERY,
          variables: {
            args: {
              searchType: "SearchTerm",
              searchValue: searchTerm,
              includeThirdParty: false,
            },
            storeId: storeIdNum,
            context: {
              storeId: storeIdNum,
              constructorSessionId: Math.floor(Math.random() * 1000),
              constructorClientId: "web-client-" + Date.now(),
              userSegments: ["web"],
            },
            sort: { by: "relevance", order: "descending" },
            filters: [],
            first: 12,
          },
        }),
      });

      if (!response.ok) throw new Error("Failed to search products");

      const data = await response.json();
      const items = data?.data?.productSearch?.itemConnection?.items || [];
      setSearchResults(items);

      if (!items.length) setError("No products found. Try a different search term.");
    } catch (err) {
      console.error("Product search error:", err);
      setError("Error searching for products. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // ---------- Grocery list ----------
const getSortedList = () => {
  // helper: normalize department (string)
  const deptKey = (loc) => (loc?.department ?? "").toString();

  // helper: aisle number (fallback big number so unknowns go last)
  const aisleNum = (loc) => {
    const n = Number.parseInt(loc?.aisle, 10);
    return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
  };

  // helper: section number (fallback big number so unknowns go last)
  const sectionNum = (loc) => {
    const n = Number.parseInt(loc?.section, 10);
    return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
  };

  return [...groceryList].sort((a, b) => {
    // push missing locations to the bottom
    if (!a.location && !b.location) return 0;
    if (!a.location) return 1;
    if (!b.location) return -1;

    // 1) Department sort (asc or desc)
    const da = deptKey(a.location);
    const db = deptKey(b.location);
    if (da !== db) {
      const cmp = da.localeCompare(db);
      return deptOrder === "asc" ? cmp : -cmp;
    }

    // 2) Aisle sort (I recommend ascending within department in both modes.
    // If you ALSO want aisles reversed when deptOrder="desc", switch this logic as noted below.)
    const aisleOrder = deptOrder === "asc" ? "asc" : "desc";

    const aa = aisleNum(a.location);
    const ab = aisleNum(b.location);

    if (aa !== ab) {
    const ka = getAisleSortKey({
        storeId: selectedStore?.mfcStoreId,
        department: a.location.department,
        aisle: aa,
        aisleOrder,
    });
    const kb = getAisleSortKey({
        storeId: selectedStore?.mfcStoreId,
        department: b.location.department,
        aisle: ab,
        aisleOrder,
    });
    return ka - kb;
    }

    // 3) Serpentine section ordering per aisle:
    // Odd aisle: low->high, Even aisle: high->low
    const sa = sectionNum(a.location);
    const sb = sectionNum(b.location);


// Default serpentine behavior
const defaultSectionOrder =
  Number.isFinite(aa) && aa % 2 !== 0 ? "asc" : "desc";

// Allow per-aisle override (e.g., aisle 16 always asc)
const sectionOrder = getSectionOrderForAisle({
  storeId: selectedStore?.mfcStoreId,
  department: a.location.department,
  aisle: aa,
  defaultOrder: defaultSectionOrder,
});

const sectionCmp = sectionOrder === "asc" ? sa - sb : sb - sa;
if (sectionCmp !== 0) return sectionCmp;

// Final tie-breaker: stable per-item sequence so undo returns to same spot
const seqA = Number.isFinite(a._seq) ? a._seq : 0;
const seqB = Number.isFinite(b._seq) ? b._seq : 0;
return seqA - seqB;

  });
};


  const addToList = (product, quantity = 1) => {
    const q = Math.max(1, Number.parseInt(quantity, 10) || 1);

    const id = product.productId;
    const name = product.productName;
    const image = product.thumbnailImage?.url;

    const ilcPrimary =
      product?.storeSpecificProductDetails?.productStoreInventory?.ilcPrimary;
    const location = parseLocation(ilcPrimary);

    const priceText = product?.storeSpecificProductDetails?.productStore?.priceText || "N/A";
    const unitPriceNumber = getUnitPriceNumber(product);

    setGroceryList((prev) => {
      const existingIndex = prev.findIndex((x) => x.id === id);
      if (existingIndex >= 0) {
        const updated = [...prev];
        updated[existingIndex] = {
          ...updated[existingIndex],
          quantity: (updated[existingIndex].quantity || 1) + q,
        };
        return updated;
      }
      return [
        ...prev,
        {
          id,
          name,
          image,
          priceText,
          unitPriceNumber,
          location,
          quantity: q,
          _seq: seqRef.current++,
        },
      ];
    });

    setSearchResults((prev) => prev.filter((p) => p.productId !== id));
  };

  const removeFromList = (itemId) => {
    setGroceryList((prev) => prev.filter((item) => item.id !== itemId));
  };

  const updateQuantity = (itemId, newQuantity) => {
    const q = Number.parseInt(newQuantity, 10);
    if (!Number.isFinite(q) || q < 1) {
      removeFromList(itemId);
      return;
    }
    setGroceryList((prev) =>
      prev.map((item) => (item.id === itemId ? { ...item, quantity: q } : item))
    );
  };

const startShopping = () => {
  if (!groceryList.length) {
    setError("Please add items to your list first.");
    return;
  }
  setError("");
  setUndoStack([]);
  setStep("shopping-mode");
};


const markItemFound = (itemId) => {
  setGroceryList((prev) => {
    const item = prev.find((x) => x.id === itemId);
    if (!item) return prev;

    setUndoStack((s) => [...s, item]); // keep same object with _seq
    return prev.filter((x) => x.id !== itemId);
  });
};

const undoLastFound = () => {
  setUndoStack((s) => {
    if (!s.length) return s;

    const last = s[s.length - 1];

    setGroceryList((prev) => {
      if (prev.some((x) => x.id === last.id)) return prev;
      return [...prev, last]; // add back; sort will place it correctly
    });

    return s.slice(0, -1);
  });
};



const resetApp = () => {
  localStorage.clear();
  setStep("store-selection");
  setSelectedStore(null);
  setGroceryList([]);
  setSearchResults([]);
  setQuantities({});
  setUndoStack([]);
  setError("");
  setSearchTerm("");
  setStoreResults([]);
  setStoreQuery("");
};


  const sortedList = getSortedList();

  const totalItems = groceryList.reduce((sum, item) => sum + (item.quantity || 1), 0);
  const estimatedTotal = groceryList.reduce((sum, item) => {
    const unit = typeof item.unitPriceNumber === "number" ? item.unitPriceNumber : null;
    if (unit == null) return sum;
    return sum + unit * (item.quantity || 1);
  }, 0);

  // ---------- UI ----------
  return (
    <div className="container">
      <div className="header">
        <h1>🛒 Meijer Shopping List</h1>
        <p>Shop smarter with optimized store routing</p>
      </div>

      <div className="content">
        {error && <div className="error">{error}</div>}

        {/* Store Selection (directory-based) */}
        {step === "store-selection" && (
          <div>
            <h2 style={{ marginBottom: "15px" }}>Select Your Store</h2>

            <div style={{ marginBottom: "15px", display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <button
                className={`btn ${storeSearchMode === "zip" ? "btn-primary" : "btn-secondary"}`}
                onClick={() => {
                  setStoreSearchMode("zip");
                  setStoreResults([]);
                  setError("");
                }}
              >
                Search by Zip
              </button>
              <button
                className={`btn ${storeSearchMode === "city" ? "btn-primary" : "btn-secondary"}`}
                onClick={() => {
                  setStoreSearchMode("city");
                  setStoreResults([]);
                  setError("");
                }}
              >
                Search by City
              </button>
              <button
                className={`btn ${storeSearchMode === "state" ? "btn-primary" : "btn-secondary"}`}
                onClick={() => {
                  setStoreSearchMode("state");
                  setStoreResults([]);
                  setError("");
                }}
              >
                Search by State
              </button>
              <button
                className={`btn ${storeSearchMode === "all" ? "btn-primary" : "btn-secondary"}`}
                onClick={() => {
                  setStoreSearchMode("all");
                  setStoreResults([]);
                  setError("");
                }}
              >
                Browse by State
              </button>
            </div>

            {/* Search controls */}
            {(storeSearchMode === "zip" || storeSearchMode === "city") && (
              <div className="input-group">
                <label>{storeSearchMode === "zip" ? "Zip Code" : "City"}</label>
                <div className="search-section">
                  <input
                    type="text"
                    value={storeQuery}
                    onChange={(e) => setStoreQuery(e.target.value)}
                    placeholder={storeSearchMode === "zip" ? "e.g., 61704" : "e.g., Champaign"}
                    onKeyPress={(e) => e.key === "Enter" && runStoreSearch()}
                  />
                  <button className="btn btn-primary" onClick={runStoreSearch}>
                    Search
                  </button>
                </div>
              </div>
            )}

            {(storeSearchMode === "state" || storeSearchMode === "all") && (
              <div className="input-group">
                <label>State (2-letter)</label>
                <div className="search-section">
                  <input
                    type="text"
                    value={storeState}
                    onChange={(e) => setStoreState(e.target.value.toUpperCase())}
                    placeholder="e.g., IL"
                    maxLength={2}
                    onKeyPress={(e) => e.key === "Enter" && runStoreSearch()}
                  />
                  <button className="btn btn-primary" onClick={runStoreSearch}>
                    {storeSearchMode === "state" ? "Search" : "Browse"}
                  </button>
                </div>
              </div>
            )}

            {/* Results */}
            {storeResults.length > 0 && (
              <div style={{ marginTop: "20px" }}>
                <h3 style={{ marginBottom: "10px" }}>Stores</h3>
                <div className="store-list">
                  {storeResults.map((store) => {
                    const addr = store.address || {};
                    const line1 = addr.line1 || addr.street || "";
                    const city = addr.town || addr.city || "";
                    const st = addr.state || addr.region?.isocode || "";
                    const zip = addr.zip || addr.postalCode || "";

                    return (
                      <div
                        key={store.id}
                        className="store-card"
                        onClick={() => selectStore(store)}
                      >
                        <div className="store-name">{store.name || `Store #${store.id}`}</div>
                        <div className="store-address">
                          {line1}{line1 && city ? ", " : ""}{city}{" "}
                          {st ? st : ""} {zip ? zip : ""}
                        </div>
                        <div className="store-distance">Store #{store.id}{store.phone ? ` • ${store.phone}` : ""}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {!hasStoreDirectory && (
              <div className="empty-state" style={{ marginTop: "15px" }}>
                stores.js not detected. Make sure it loads before app.js.
              </div>
            )}
          </div>
        )}

        {/* Item Search & List Building */}
        {step === "item-search" && selectedStore && (
          <div>
            <div className="selected-store">
              <h3>📍 {selectedStore.name}</h3>
              <p style={{ color: "#666" }}>
                {selectedStore.address?.line1}
                {selectedStore.address?.town ? `, ${selectedStore.address.town}` : ""}
              </p>
            </div>

            <div className="button-group" style={{ marginBottom: "20px" }}>
              <button className="btn btn-secondary" onClick={resetApp}>
                Change Store
              </button>
              {groceryList.length > 0 && (
                <button className="btn btn-success" onClick={startShopping}>
                  Start Shopping ({groceryList.length} items)
                </button>
              )}
            </div>

            <div className="button-group" style={{ marginBottom: "20px" }}>
                <button
                    className={`btn ${deptOrder === "asc" ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setDeptOrder("asc")}
                >
                    Start with Produce
                </button>

                <button
                    className={`btn ${deptOrder === "desc" ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setDeptOrder("desc")}
                >
                    End with Produce
                </button>
            </div>

                <div style={{ marginTop: "15px", padding: "12px", background: "#f5f7ff", borderRadius: "12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
                    <div><strong>Total items:</strong> {totalItems}</div>
                    <div>
                      <strong>Estimated total:</strong>{" "}
                      {estimatedTotal > 0 ? `$${estimatedTotal.toFixed(2)}` : "—"}
                    </div>
                  </div>
                </div>
            <h2 style={{ marginBottom: "15px" }}>Add Items</h2>
            <div className="search-section">
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search for products..."
                onKeyPress={(e) => e.key === "Enter" && searchProducts()}
              />
              <button className="btn btn-primary" onClick={searchProducts} disabled={loading}>
                {loading ? "Searching..." : "Search"}
              </button>
            </div>

            {loading && <div className="loading">Searching...</div>}

            {searchResults.length > 0 && (
              <div>
                <h3 style={{ margin: "20px 0 10px" }}>Search Results</h3>
                <div className="product-grid">
                  {searchResults.map((product) => {
                    const id = product.productId;
                    const qty = quantities[id] || 1;
                    const priceText =
                      product?.storeSpecificProductDetails?.productStore?.priceText || "N/A";

                    return (
                      <div key={id} className="product-card">
                        <img
                          src={product.thumbnailImage?.url}
                          alt={product.productName}
                          className="product-image"
                        />
                        <div className="product-name">{product.productName}</div>
                        <div className="product-price">{priceText}</div>

                        {/* Quantity selector */}
                        <div
                          style={{
                            marginTop: "10px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: "8px",
                          }}
                        >
                          <button
                            className="btn btn-secondary"
                            onClick={() =>
                              setQuantities((prev) => ({
                                ...prev,
                                [id]: Math.max(1, (prev[id] || 1) - 1),
                              }))
                            }
                            style={{ fontSize: "14px", padding: "6px 12px", minWidth: "32px" }}
                          >
                            -
                          </button>

                          <input
                            type="number"
                            min="1"
                            value={qty}
                            onChange={(e) => {
                              const v = Math.max(1, Number.parseInt(e.target.value, 10) || 1);
                              setQuantities((prev) => ({ ...prev, [id]: v }));
                            }}
                            style={{
                              width: "55px",
                              textAlign: "center",
                              padding: "6px",
                              border: "2px solid #e0e0e0",
                              borderRadius: "6px",
                            }}
                          />

                          <button
                            className="btn btn-secondary"
                            onClick={() =>
                              setQuantities((prev) => ({
                                ...prev,
                                [id]: (prev[id] || 1) + 1,
                              }))
                            }
                            style={{ fontSize: "14px", padding: "6px 12px", minWidth: "32px" }}
                          >
                            +
                          </button>
                        </div>

                        <button
                          className="btn btn-primary"
                          onClick={() => {
                            addToList(product, qty);
                            setQuantities((prev) => ({ ...prev, [id]: 1 }));
                          }}
                          style={{ width: "100%", marginTop: "10px" }}
                        >
                          Add to List
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {groceryList.length > 0 && (
              <div className="grocery-list">
                <h2>Your Shopping List ({groceryList.length} items)</h2>

                {sortedList.map((item) => {
                  const lineTotal =
                    typeof item.unitPriceNumber === "number"
                      ? (item.unitPriceNumber * (item.quantity || 1)).toFixed(2)
                      : null;

                  return (
                                <div
              key={item.id}
              className="list-item"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "12px",
              }}
            >
                                      {/* Thumbnail all the way left */}
              <img
                src={item.image}
                alt={item.name}
                style={{
                  width: "56px",
                  height: "56px",
                  objectFit: "cover",
                  borderRadius: "10px",
                  background: "#f2f2f2",
                  flex: "0 0 auto",
                }}
                onError={(e) => {
                  // hide broken images gracefully
                  e.currentTarget.style.display = "none";
                }}
              />
                      <div className="list-item-info" style={{ flex: "1 1 auto" }}>
                        <div className="list-item-details">
                          <h3 style={{ marginBottom: "6px" }}>{item.name}</h3>

                          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}>
                            <div className="list-item-location">{formatLocation(item.location)}</div>

                            <div style={{ color: "#666", fontWeight: 600 }}>
                              Qty: {item.quantity || 1}
                            </div>

                            <div style={{ color: "#666" }}>
                              {item.priceText}
                              {lineTotal ? ` • Line: $${lineTotal}` : ""}
                            </div>
                          </div>

                          <div style={{ marginTop: "10px", display: "flex", alignItems: "center", gap: "8px" }}>
                            <button
                              className="btn btn-secondary"
                              onClick={() => updateQuantity(item.id, (item.quantity || 1) - 1)}
                              style={{ fontSize: "12px", padding: "6px 10px" }}
                            >
                              -
                            </button>

                            <input
                              type="number"
                              min="1"
                              value={item.quantity || 1}
                              onChange={(e) => updateQuantity(item.id, e.target.value)}
                              style={{
                                width: "60px",
                                textAlign: "center",
                                padding: "6px",
                                border: "2px solid #e0e0e0",
                                borderRadius: "8px",
                              }}
                            />

                            <button
                              className="btn btn-secondary"
                              onClick={() => updateQuantity(item.id, (item.quantity || 1) + 1)}
                              style={{ fontSize: "12px", padding: "6px 10px" }}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>

                      <button className="btn btn-danger" onClick={() => removeFromList(item.id)}>
                        Remove
                      </button>
                    </div>
                  );
                })}


              </div>
            )}
          </div>
        )}

{/* Shopping Mode (ALL ITEMS + THUMBNAILS + UNDO) */}
{step === "shopping-mode" && (
  <div className="shopping-mode">
                    <div style={{ marginTop: "15px", padding: "12px", background: "#f5f7ff", borderRadius: "12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
                    <div><strong>Total items:</strong> {totalItems}</div>
                    <div>
                      <strong>Estimated total:</strong>{" "}
                      {estimatedTotal > 0 ? `$${estimatedTotal.toFixed(2)}` : "—"}
                    </div>
                  </div>
                </div>

                    <button
      className="btn btn-secondary"
      onClick={() => setStep("item-search")}
      style={{ marginTop: "15px" }}
    >
      ← Back to List
    </button>
    <div
      className="progress"
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: "12px",
        flexWrap: "wrap",
      }}
    >
      <div>
        {sortedList.length} item{sortedList.length === 1 ? "" : "s"} remaining
      </div>

      <button
        className="btn btn-secondary"
        onClick={undoLastFound}
        disabled={undoStack.length === 0}
        title={undoStack.length === 0 ? "Nothing to undo" : "Undo last found item"}
      >
        ↩ Undo{undoStack.length ? ` (${undoStack.length})` : ""}
      </button>
    </div>

    {sortedList.length === 0 ? (
      <div className="empty-state" style={{ marginTop: "15px" }}>
        All done 🎉
      </div>
    ) : (
      <div className="grocery-list" style={{ marginTop: "15px" }}>
        {sortedList.map((item) => {
          const lineTotal =
            typeof item.unitPriceNumber === "number"
              ? (item.unitPriceNumber * (item.quantity || 1)).toFixed(2)
              : null;

          return (
            <div
              key={item.id}
              className="list-item"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "12px",
              }}
            >
              {/* Thumbnail all the way left */}
              <img
                src={item.image}
                alt={item.name}
                style={{
                  width: "56px",
                  height: "56px",
                  objectFit: "cover",
                  borderRadius: "10px",
                  background: "#f2f2f2",
                  flex: "0 0 auto",
                }}
                onError={(e) => {
                  // hide broken images gracefully
                  e.currentTarget.style.display = "none";
                }}
              />

              <div className="list-item-info" style={{ flex: "1 1 auto" }}>
                <div className="list-item-details">
                  <h3 style={{ marginBottom: "6px" }}>{item.name}</h3>

                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "10px",
                      alignItems: "center",
                    }}
                  >
                    <div className="list-item-location">
                      {formatLocation(item.location)}
                    </div>

                    <div style={{ color: "#666", fontWeight: 600 }}>
                      Qty: {item.quantity || 1}
                    </div>

                    <div style={{ color: "#666" }}>
                      {item.priceText}
                      {lineTotal ? ` • Line: $${lineTotal}` : ""}
                    </div>
                  </div>
                </div>
              </div>

              <button
                className="btn btn-success"
                onClick={() => markItemFound(item.id)}
                style={{ flex: "0 0 auto" }}
              >
                ✓ Found
              </button>
            </div>
          );
        })}
      </div>
    )}


  </div>
)}


      </div>
    </div>
  );
}

ReactDOM.render(<App />, document.getElementById("root"));
