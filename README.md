# Meijer Shopping List App

A React-based shopping list app that helps you navigate Meijer stores efficiently by organizing items based on their in-store locations.

## Files

- `index.html` - Main HTML file
- `styles.css` - All CSS styling
- `stores.js` - Store directory and helper functions (255 stores)
- `app.js` - Main React application logic

Simply open `index.html` in your web browser. No build process or server required!

## How to Use

### 1. Select Your Store
- Enter your zip code
- Click "Search" to find nearby Meijer stores
- Click on a store to select it

### 2. Build Your Shopping List
- Search for products by name
- Click "Add to List" for items you want
- Items are automatically sorted by their in-store location

### 3. Shopping Mode
- Click "Start Shopping" when your list is ready
- Follow the optimized route through the store
- Mark items as "Found" as you collect them
- Items are shown one at a time in the most efficient order

## Features

- **255 Meijer Stores** across IL, IN, KY, MI, OH, and WI
- **Zip Code Search** to find nearby stores
- **Product Search** via Meijer's GraphQL API
- **Smart Routing** organizes items by Department → Aisle → Section
- **Local Storage** saves your store and list between sessions
- **Shopping Mode** guides you item-by-item through the store

## Store Location Format

Items are organized by their location code (e.g., "B-9-20-10"):
- **B** = Department
- **9** = Aisle number  
- **20** = Section
- **10** = Subsection

The app automatically sorts your list to minimize backtracking!

## Browser Compatibility

Works in all modern browsers (Chrome, Firefox, Safari, Edge). Requires JavaScript enabled.

## Notes

- The app searches Meijer's API directly, so it always shows current products and prices
- Your selected store and shopping list are saved in your browser
- Click "Change Store" to start over with a new store
