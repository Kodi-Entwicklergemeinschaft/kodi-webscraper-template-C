const { google } = require('googleapis');
const sheets = google.sheets('v4');


async function getSheetData(auth, sheetCreds) {
    const sheetId = sheetCreds.sheetId;
    const pageName = sheetCreds.pageName;
    try {
        const response = await sheets.spreadsheets.values.get({
            auth: auth,
            spreadsheetId: sheetId,
            range: `${pageName}!A1:L`, 
        });
        if(response.status  > 210) {
            throw new Error(`Error fetching sheet Data: Google Sheets issue`);
          }
        const rows = response.data.values ? response.data.values : false;
        if (rows && rows.length) {
            const headers = rows[0];
            const values = rows.slice(1).map(row => {
                let obj = {};
                headers.forEach((header, index) => {
                    obj[header] = row[index] || null;
                });
                return obj;
            });
            return values;
        } else {
            console.log('No data found.');
            return [];
        }
    } catch (err) {
        console.error('The API returned an error: ' + err);
        throw err;
    }
}

async function clearSheetData(auth, sheetCreds) {
    const sheetId = sheetCreds.sheetId;
    const pageName = sheetCreds.pageName;
    
    return new Promise((resolve, reject) => {
        sheets.spreadsheets.values.clear({
            auth: auth,
            spreadsheetId: sheetId,
            range: `${pageName}!A2:L`,
        }, (err, res) => {
            if (err) {
                console.error('The API returned an error: ' + err);
                reject(err);
            } else {
                resolve(res.data);
            }
        });
    });
}

module.exports = {
    getSheetData,
    clearSheetData
}