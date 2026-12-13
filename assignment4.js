
const mysql = require("mysql2/promise");
const express = require("express");

const app = express();
app.use(express.json());

let pool;

async function setupDatabase() {
    const connection = await mysql.createConnection({
        host: "localhost",
        user: "root",
        password: ""
    });

    await connection.query(
        "CREATE DATABASE IF NOT EXISTS retail_store"
    );

    await connection.end();

    pool = mysql.createPool({
        host: "localhost",
        user: "root",
        password: "",
        database: "retail_store",
        waitForConnections: true,
        connectionLimit: 10
    });

    await pool.query(`
        CREATE TABLE IF NOT EXISTS Suppliers (
            SupplierID INT AUTO_INCREMENT PRIMARY KEY,
            SupplierName VARCHAR(100),
            ContactNumber VARCHAR(15)
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS Products (
            ProductID INT AUTO_INCREMENT PRIMARY KEY,
            ProductName VARCHAR(100) NOT NULL,
            Price DECIMAL(10,2),
            StockQuantity INT,
            SupplierID INT,
            FOREIGN KEY (SupplierID)
            REFERENCES Suppliers(SupplierID)
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS Sales (
            SaleID INT AUTO_INCREMENT PRIMARY KEY,
            ProductID INT,
            QuantitySold INT,
            SaleDate DATE,
            FOREIGN KEY (ProductID)
            REFERENCES Products(ProductID)
        )
    `);

    const [categoryColumns] = await pool.query(
        "SHOW COLUMNS FROM Products LIKE 'Category'"
    );

    if (categoryColumns.length === 0) {
        await pool.query(
            "ALTER TABLE Products ADD COLUMN Category VARCHAR(100)"
        );
    }

    await pool.query(
        "ALTER TABLE Products DROP COLUMN Category"
    );

    await pool.query(`
        ALTER TABLE Suppliers
        MODIFY ContactNumber VARCHAR(15)
    `);

    await pool.query(`
        ALTER TABLE Products
        MODIFY ProductName VARCHAR(100) NOT NULL
    `);

    console.log("Database and tables created successfully!");

    let [suppliers] = await pool.execute(
        "SELECT SupplierID FROM Suppliers WHERE SupplierName = ? LIMIT 1",
        ["FreshFoods"]
    );

    let supplierID;

    if (suppliers.length === 0) {
        const [result] = await pool.execute(
            "INSERT INTO Suppliers (SupplierName, ContactNumber) VALUES (?, ?)",
            ["FreshFoods", "01001234567"]
        );

        supplierID = result.insertId;
    } else {
        supplierID = suppliers[0].SupplierID;
    }

    const products = [
        ["Milk", 15.00, 50],
        ["Bread", 10.00, 30],
        ["Eggs", 20.00, 40]
    ];

    for (const product of products) {
        const [existing] = await pool.execute(
            "SELECT ProductID FROM Products WHERE ProductName = ? LIMIT 1",
            [product[0]]
        );

        if (existing.length === 0) {
            await pool.execute(
                `INSERT INTO Products
                (ProductName, Price, StockQuantity, SupplierID)
                VALUES (?, ?, ?, ?)`,
                [product[0], product[1], product[2], supplierID]
            );
        }
    }

    const [milk] = await pool.execute(
        "SELECT ProductID FROM Products WHERE ProductName = ? LIMIT 1",
        ["Milk"]
    );

    if (milk.length > 0) {
        const [existingSale] = await pool.execute(
            `SELECT SaleID FROM Sales
             WHERE ProductID = ? AND QuantitySold = ? AND SaleDate = ?`,
            [milk[0].ProductID, 2, "2025-05-20"]
        );

        if (existingSale.length === 0) {
            await pool.execute(
                `INSERT INTO Sales (ProductID, QuantitySold, SaleDate)
                 VALUES (?, ?, ?)`,
                [milk[0].ProductID, 2, "2025-05-20"]
            );
        }
    }

    console.log("Seed data inserted successfully!");

    await pool.query(`
        CREATE USER IF NOT EXISTS
        'store_manager'@'localhost'
        IDENTIFIED BY 'store_manager123'
    `);

    await pool.query(`
        GRANT SELECT, INSERT, UPDATE
        ON retail_store.*
        TO 'store_manager'@'localhost'
    `);

    await pool.query(`
        REVOKE UPDATE
        ON retail_store.*
        FROM 'store_manager'@'localhost'
    `);

    await pool.query(`
        GRANT DELETE
        ON retail_store.Sales
        TO 'store_manager'@'localhost'
    `);

    console.log("Database permissions configured!");
}

app.post("/products", async (req, res) => {
    try {
        const { ProductName, Price, StockQuantity, SupplierID } = req.body;

        const [result] = await pool.execute(
            `INSERT INTO Products
            (ProductName, Price, StockQuantity, SupplierID)
            VALUES (?, ?, ?, ?)`,
            [ProductName, Price, StockQuantity, SupplierID]
        );

        res.status(201).json({
            message: "Product added successfully",
            ProductID: result.insertId
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get("/products", async (req, res) => {
    try {
        const [products] = await pool.query(
            "SELECT * FROM Products"
        );

        res.json(products);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get("/products/:id", async (req, res) => {
    try {
        const [products] = await pool.execute(
            "SELECT * FROM Products WHERE ProductID = ?",
            [req.params.id]
        );

        if (products.length === 0) {
            return res.status(404).json({ message: "Product not found" });
        }

        res.json(products[0]);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.patch("/products/:id", async (req, res) => {
    try {
        const { ProductName, Price, StockQuantity, SupplierID } = req.body;

        const [result] = await pool.execute(
            `UPDATE Products SET
            ProductName = COALESCE(?, ProductName),
            Price = COALESCE(?, Price),
            StockQuantity = COALESCE(?, StockQuantity),
            SupplierID = COALESCE(?, SupplierID)
            WHERE ProductID = ?`,
            [ProductName, Price, StockQuantity, SupplierID, req.params.id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: "Product not found" });
        }

        res.json({ message: "Product updated successfully" });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.delete("/products/:id", async (req, res) => {
    try {
        const [result] = await pool.execute(
            "DELETE FROM Products WHERE ProductID = ?",
            [req.params.id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: "Product not found" });
        }

        res.json({ message: "Product deleted successfully" });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

app.post("/suppliers", async (req, res) => {
    try {
        const { SupplierName, ContactNumber } = req.body;

        const [result] = await pool.execute(
            `INSERT INTO Suppliers (SupplierName, ContactNumber)
             VALUES (?, ?)`,
            [SupplierName, ContactNumber]
        );

        res.status(201).json({
            message: "Supplier added successfully",
            SupplierID: result.insertId
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get("/suppliers", async (req, res) => {
    try {
        const [suppliers] = await pool.query(
            "SELECT * FROM Suppliers"
        );

        res.json(suppliers);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.patch("/suppliers/:id", async (req, res) => {
    try {
        const { SupplierName, ContactNumber } = req.body;

        const [result] = await pool.execute(
            `UPDATE Suppliers SET
            SupplierName = COALESCE(?, SupplierName),
            ContactNumber = COALESCE(?, ContactNumber)
            WHERE SupplierID = ?`,
            [SupplierName, ContactNumber, req.params.id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: "Supplier not found" });
        }

        res.json({ message: "Supplier updated successfully" });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.delete("/suppliers/:id", async (req, res) => {
    try {
        const [result] = await pool.execute(
            "DELETE FROM Suppliers WHERE SupplierID = ?",
            [req.params.id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: "Supplier not found" });
        }

        res.json({ message: "Supplier deleted successfully" });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

app.post("/sales", async (req, res) => {
    try {
        const { ProductID, QuantitySold, SaleDate } = req.body;

        const [result] = await pool.execute(
            `INSERT INTO Sales (ProductID, QuantitySold, SaleDate)
             VALUES (?, ?, ?)`,
            [ProductID, QuantitySold, SaleDate]
        );

        res.status(201).json({
            message: "Sale recorded successfully",
            SaleID: result.insertId
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get("/sales", async (req, res) => {
    try {
        const [sales] = await pool.query(
            "SELECT * FROM Sales"
        );

        res.json(sales);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get("/sales/product/:productId", async (req, res) => {
    try {
        const [sales] = await pool.execute(
            "SELECT * FROM Sales WHERE ProductID = ?",
            [req.params.productId]
        );

        res.json(sales);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.patch("/products/bread/price", async (req, res) => {
    try {
        const [result] = await pool.execute(
            "UPDATE Products SET Price = 25.00 WHERE ProductName = 'Bread'"
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: "Bread not found" });
        }

        res.json({ message: "Bread price updated to 25.00" });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.delete("/products/eggs", async (req, res) => {
    try {
        const [result] = await pool.execute(
            "DELETE FROM Products WHERE ProductName = 'Eggs'"
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: "Eggs not found" });
        }

        res.json({ message: "Eggs deleted successfully" });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

app.get("/reports/total-sold", async (req, res) => {
    try {
        const [report] = await pool.query(`
            SELECT
                Products.ProductID,
                Products.ProductName,
                COALESCE(SUM(Sales.QuantitySold), 0) AS TotalQuantitySold
            FROM Products
            LEFT JOIN Sales
            ON Products.ProductID = Sales.ProductID
            GROUP BY Products.ProductID, Products.ProductName
        `);

        res.json(report);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get("/reports/highest-stock", async (req, res) => {
    try {
        const [product] = await pool.query(`
            SELECT * FROM Products
            ORDER BY StockQuantity DESC
            LIMIT 1
        `);

        res.json(product);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get("/reports/suppliers-starting-with-f", async (req, res) => {
    try {
        const [suppliers] = await pool.query(`
            SELECT * FROM Suppliers
            WHERE SupplierName LIKE 'F%'
        `);

        res.json(suppliers);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get("/reports/never-sold", async (req, res) => {
    try {
        const [products] = await pool.query(`
            SELECT Products.*
            FROM Products
            LEFT JOIN Sales
            ON Products.ProductID = Sales.ProductID
            WHERE Sales.SaleID IS NULL
        `);

        res.json(products);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get("/reports/sales-details", async (req, res) => {
    try {
        const [sales] = await pool.query(`
            SELECT
                Sales.SaleID,
                Products.ProductName,
                Sales.QuantitySold,
                Sales.SaleDate
            FROM Sales
            INNER JOIN Products
            ON Sales.ProductID = Products.ProductID
        `);

        res.json(sales);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

setupDatabase()
    .then(() => {
        app.listen(3000, () => {
            console.log("Server running on port 3000");
        });
    })
    .catch((error) => {
        console.log("Setup Error:", error.message);
    });
