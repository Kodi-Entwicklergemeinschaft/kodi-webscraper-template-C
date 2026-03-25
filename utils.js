const { Database } = require("utils-heidi");
require("dotenv").config();
const tables = require("./constants/tableNames");
const { google } = require('googleapis');
const { getSheetData, clearSheetData} = require('./sheetData');
const categories = require("./constants/categories");
const defaultImageCount = require("./constants/defaultImagesInBucketCount");
const {createTimestamp} = require('./dateParser')

const db = new Database(
    process.env.DATABASE_HOST,
    process.env.DATABASE_USER,
    process.env.DATABASE_PASSWORD,
    process.env.DATABASE_NAME,
    process.env.DATABASE_PORT
  );
const NO_OF_LAST_DAYS = process.env.NO_OF_LAST_DAYS ? parseInt(process.env.NO_OF_LAST_DAYS) : 2;
let credentials;
if (process.env.SERVICE_ACCOUNT) {
try {
    credentials = JSON.parse(process.env.SERVICE_ACCOUNT);
} catch (error) {
    console.error('Error parsing JSON:', error);
}
} else {
    console.error('Sheet credentials are not defined');
}

// Helper: normalize strings for stable hashing
function norm(v) {
    return String(v || "").trim().toLowerCase();
}

// Helper: compact deterministic hash (djb2 -> base36)
function djb2Base36(str) {
    let h = 5381 >>> 0;
    for (let i = 0; i < str.length; i++) {
        h = (((h << 5) + h) + str.charCodeAt(i)) >>> 0;
    }
    return h.toString(36);
}

// Build a deterministic unique link
async function buildStableLink(listing, metadata) {
    const base = metadata.accountWebsite || '';
    const t = norm(listing.title);
    const s = norm(listing.startDate);
    const l = norm(listing.location);
    const addr = norm(listing.address);

    const raw = [t, s, l, addr].join('|');
    const baseKey = djb2Base36(raw);

    if (!buildStableLink._occ) buildStableLink._occ = new Map();
    const seen = buildStableLink._occ.get(baseKey) || 0;
    const idx = seen + 1;
    buildStableLink._occ.set(baseKey, idx);
    const k = idx === 1 ? baseKey : `${baseKey}-${idx}`;

    const te = encodeURIComponent(t);
    const se = encodeURIComponent(s);
    const le = encodeURIComponent(l);
    return `${base}?k=${k}&t=${te}&s=${se}&l=${le}`;
}

async function clearSheet(sheetDetails){

    const authClient = new google.auth.JWT(
        credentials.client_email,
        null,
        credentials.private_key,
        ['https://www.googleapis.com/auth/spreadsheets']
    );
    try {
        await authClient.authorize();
        const response = await clearSheetData(authClient, sheetDetails);
        return response;
    } catch (error) {
        throw new Error(`Error clearing google sheets: ${error}`)
    }
}

async function fetchData(sheetDetails) {
    // Authenticate a JWT client with the service account.
    const authClient = new google.auth.JWT(
        credentials.client_email,
        null,
        credentials.private_key,
        ['https://www.googleapis.com/auth/spreadsheets']
    );
    try {
      await authClient.authorize();
      const sheetData = await getSheetData(authClient, sheetDetails);
      return sheetData; 
    } catch (error) {
      throw new Error(`Error fetching google sheets: ${error}`)
    }
}

function convertDateToDDMMYYYY(dateString) {
    const mmddRegex = /^(0[1-9]|1[0-2])\/([0-2][0-9]|3[01])$/;

    if (mmddRegex.test(dateString)) {
        const [month, day] = dateString.split("/");
        const currentYear = new Date().getFullYear();
        const convertedDate = `${day}.${month}.${currentYear}`;

        return convertedDate;
    } else {
        return dateString;
    }
}

async function eventsCategoryFilter(listing){
    try {
        let startDate;
        const today = new Date();
        let endDateCheck;
        if (!listing.startDate || listing.startDate === "Heute" || listing.startDate === ""){
            listing.startDate = `${today.getDate().toString().padStart(2, '0')}.${(today.getMonth() + 1).toString().padStart(2, '0')}.${today.getFullYear()}`;
            startDate = listing.startDate;
            listing.startDate = createTimestamp(listing.startDate, listing.startTime);
        } else {
            startDate = listing.startDate;
            if (listing.endDate && typeof startDate === 'string') {
                const endRefStr = convertDateToDDMMYYYY(listing.endDate);
                const endRefTs = createTimestamp(endRefStr);
                const endRef = new Date(endRefTs);
                if (!isNaN(endRef.getTime())) {
                    const endYear = endRef.getFullYear();
                    const endMonth = endRef.getMonth() + 1;
                    const sd = startDate.trim();
                    if (/^\d{1,2}$/.test(sd)) {
                        const d = parseInt(sd, 10);
                        startDate = `${String(d).padStart(2,'0')}.${String(endMonth).padStart(2,'0')}.${endYear}`;
                    } else {
                        const m = sd.match(/^(\d{1,2})([.\/])(\d{1,2})$/);
                        if (m) {
                            const a = parseInt(m[1],10);
                            const sep = m[2];
                            const b = parseInt(m[3],10);
                            let day, month;
                            if (a > 12 && b <= 12) { day = a; month = b; }
                            else if (b > 12 && a <= 12) { day = b; month = a; }
                            else if (sep === '/') { month = a; day = b; }
                            else { day = a; month = b; }
                            startDate = `${String(day).padStart(2,'0')}.${String(month).padStart(2,'0')}.${endYear}`;
                        }
                    }
                }
            }
            listing.startDate = convertDateToDDMMYYYY(startDate);
            listing.startDate = createTimestamp(listing.startDate, listing.startTime);
        }

        if (!listing.endDate || listing.endDate === ""){
            endDateCheck = new Date(createTimestamp(convertDateToDDMMYYYY(startDate)));
        } else {
            endDateCheck = new Date(createTimestamp(convertDateToDDMMYYYY(listing.endDate)));
        }
        // if (endDateCheck < today){
        //     return null;
        // }
        
        if(!listing.endDate || listing.endDate ===""){
            listing.endDate = startDate;
            listing.endDate = convertDateToDDMMYYYY(listing.endDate);
            listing.expiryDate = createTimestamp(listing.endDate, listing.endTime);
            listing.endDate = createTimestamp(listing.endDate, listing.endTime);
        } else {
            listing.endDate = convertDateToDDMMYYYY(listing.endDate);
            listing.expiryDate = createTimestamp(listing.endDate, listing.endTime);
            listing.endDate = createTimestamp(listing.endDate, listing.endTime);
        }
        delete listing.startTime;
        delete listing.endTime;
    } catch (error) {
        throw new Error("Invalid date format", 400) 
    }
    return listing;
}

async function essenOrPOICategoryFilter(listing){
    const today = new Date();
    let startDate;
    if(listing.startDate === "Heute" || listing.startDate === ""){
        listing.startDate = `${today.getDate().toString().padStart(2, '0')}.${(today.getMonth() + 1).toString().padStart(2, '0')}.${today.getFullYear()}`;
        startDate = listing.startDate;
        listing.startDate = createTimestamp(listing.startDate, listing.startTime);
    } else {
        listing.startDate = createTimestamp(listing.startDate, listing.startTime);
    }
    listing.expiryDate = null;
    return listing;
}

async function parseGoogleSheetData(listing, userId, showExternal, metadata, categoryId) {
    if (!listing.title || listing.title === ''){
        return null;
    }
    if (!listing.link || listing.link === '') {
        listing.link = await buildStableLink(listing, metadata);
    }
    if (!listing.description || listing.description === ''){
        listing.description=listing.title;
    }
    let date = new Date()
    let createdListingDate;
    if(listing.createdAt){
        createdListingDate = convertDateToDDMMYYYY(listing.createdAt);
        createdListingDate = createTimestamp(createdListingDate);
    }
    if(listing.date){
        const checkDate = createTimestamp(listing.date);
        if(checkDate){
            const twoDaysAgo = new Date();
            twoDaysAgo.setDate(twoDaysAgo.getDate() - NO_OF_LAST_DAYS);
            const checkDateObj = new Date(checkDate);

            if(checkDateObj >= twoDaysAgo){
                listing.createdAt = checkDateObj.toISOString().slice(0,10); // if the listing is new, assigning it the current date
            }
            else{
                return null;   // if the listing is older than {NO_OF_LAST_DAYS} days, ignoring it.
            } 
        } else {
            listing.createdAt = date.toISOString().slice(0,10); // if the reformatDate function couldn't identify the date format, then assigning it the current date., 
        }
    } else {
        listing.createdAt = date.toISOString().slice(0,10); // if there is no date, then assigning it the current date
    }
    if (createdListingDate){
        listing.createdAt = createdListingDate;
    }
    let createdAtDate = new Date(listing.createdAt);
    createdAtDate.setDate(createdAtDate.getDate() + 14);
    if(!listing.startDate){
        listing.startDate = null;
    }
    if (categoryId !== 3){
        listing.expiryDate = createdAtDate.toISOString().split('T')[0];
    }
    if (!listing.endDate){
        listing.endDate = null;
    }
    if (categoryId === 3){
        try {
            listing = await eventsCategoryFilter(listing)
            if(!listing || listing === null){
                return null;
            }
        } catch (error) {
            // console logging to see the invalid listings in the logs
            console.log(`invalid date format for listing: ${listing.link}`) 
            return null;
        }
    } else if (categoryId === 13 || categoryId === 21) {  // eatOrDrink or Highlights Category
        try {
            listing = await essenOrPOICategoryFilter(listing)
        } catch (err) {
            console.log("Date creation went wrong", err);
            return null;
        }
    }
    if(metadata.accountWebsite.startsWith("https://www.presseportal.de/blaulicht/r")){ // to stop ads from presseportal
        if(!listing.link.startsWith("https://www.presseportal.de/blaulicht/")){
            return null;
        }
        else{
            listing.website = listing.link;
        }
    } else {
        listing.website = listing.link;
    }
    listing.id=null;
    listing.userId = userId;
    listing.statusId = 1;
    listing.villageId = null;
    listing.sourceId = 3; // WebScrapper
    listing.externalId = listing.website;
    listing.categoryId = metadata.categoryId;
    if(metadata.subcategoryId)
        listing.subcategoryId = metadata.subcategoryId;
    else
        listing.subcategoryId = null;
    if(listing.image) {
        // Check if the logo is from the img.ecmaps.de/remote/.jpg? domain
        const isEcmapsDomain = listing.image.startsWith('img.ecmaps.de/remote/.jpg?');
    
        if (isEcmapsDomain) {
            // Extract the `url` parameter from the image URL, if it exists
            const queryString = listing.image.split('?')[1];
            
            if (queryString) {
                const urlParams = new URLSearchParams(queryString);
                const extractedUrl = urlParams.get('url');
    
                if (extractedUrl) {
                    const decodedUrl = decodeURIComponent(extractedUrl);

                    // Check if the decoded URL is a valid URL
                    let isValidUrl = false;
                    try {
                        new URL(decodedUrl);
                        isValidUrl = true;
                    } catch (e) {
                        isValidUrl = false;
                    }

                    // If the URL is not valid, set the logo to the default image
                    listing.logo = isValidUrl ? decodedUrl : process.env.REACT_APP_BUCKET_HOST + addDefaultImage(listing.categoryId);
                }
            }
        } else {
            listing.logo = listing.image;
        }
    } else {
        listing.logo = process.env.REACT_APP_BUCKET_HOST + addDefaultImage(listing.categoryId)
    }    
    listing.showExternal = showExternal ? showExternal : false;
    if(listing.location){
        listing.place = listing.location;
    } else {
        listing.place = null;
    }
    if (!listing.address){
        listing.address=null;
    }

    const todayMidnight = new Date();
    todayMidnight.setHours(0, 0, 0, 0);
    const expiryDate = new Date(listing.expiryDate);
    if (expiryDate < todayMidnight) {
        listing.statusId = 2; // Set status to "expired"
    }
    delete listing.location;
    delete listing.link;
    delete listing.date;
    delete listing.image;
    return listing;
}

async function createNewMediaUser(mediaUserName, accountWebsite, metadata){
    console.log(`Creating new media user: ${mediaUserName} `);
    // Create new user Account
    let insertionData_user;
    try {
        insertionData_user = {
            firstname: "Scraper",
            lastname: mediaUserName,
            roleId: 3,
            username:
                mediaUserName +
                "_" +
                String(Math.floor(Math.random() * (999 - 100 + 1) + 100)),
            email: "mail_" +mediaUserName+ "@heidi-app.de",
            emailVerified: true,
            website: accountWebsite,
            };
        const responseGetCoreUser = await db.get(tables.USER_TABLE, null, [{key: "email", value: insertionData_user.email, sign: "="}])
        if(responseGetCoreUser && responseGetCoreUser.rows.length > 0) {
            throw new Error(`Error creatinga a new user: User Already Exists with this email`)
        } else {
            const responseCoreUserTable = await db.create(
                tables.USER_TABLE,
                null,
                insertionData_user
            );
            metadata.userId = responseCoreUserTable.id
            await db.update(tables.MEDIA_ACCOUNT, null,
                { metadata: JSON.stringify(metadata) },
                { username: mediaUserName } 
            )
            return responseCoreUserTable.id;
        }
        
    } catch (error) {
        throw new Error(`Error creatinga a new user: ${error}`)
    }   
}

async function createTemporaryTable(updatedListings){
    const currentTimestamp = Math.floor(Date.now() / 1000);
    const tableName = `temp_listings_${currentTimestamp}`;
    let queryCreateTable = `CREATE TABLE IF NOT EXISTS ${tableName} (
        id INT,
        title VARCHAR(255),
        description TEXT,
        createdAt DATETIME,
        startDate DATETIME,
        website TEXT,
        userId INT,
        expiryDate DATETIME,
        endDate DATETIME,
        statusId INT,
        villageId INT,
        sourceId INT,
        logo VARCHAR(1000),
        externalId TEXT,
        categoryId INT,
        subcategoryId INT,
        showExternal boolean,
        place varchar(255),
        address varchar(255),
        UNIQUE (externalId(767))
    );`;
    let insertQuery = `INSERT INTO ${tableName} (title, description, createdAt, startDate, expiryDate, endDate, website, id, userId, statusId, sourceId, externalId, categoryId, subcategoryId, logo, showExternal, place, address) VALUES ?`;
    try {
        await db.callQuery(queryCreateTable);
        const sqlListings = updatedListings.map((post) => [post.title, post.description, post.createdAt, post.startDate, post.expiryDate, post.endDate, post.website, post.id, post.userId, post.statusId, post.sourceId, post.externalId, post.categoryId, post.subcategoryId, post.logo, post.showExternal, post.place, post.address]);
        await db.callQuery(insertQuery, [sqlListings]);
        return tableName;
    } catch (error) {
        let query = `DROP TABLE IF EXISTS ${tableName};`;
        await db.callQuery(query);
        throw new Error(`Error creating temporary table: ${error}`);
    }

}

async function getCityUserId(coreUserId, cityId){
    let cityUserId;
    try {
        const responseCoreUserTable = await db.get(tables.USER_TABLE, null, [
            { key: "id", value: coreUserId, sign: "=" }],
            undefined,
            ["username", "firstname", "lastname", "email", "phoneNumber", "image", "description", "website", "roleId"]
        );
        const data = responseCoreUserTable.rows;
        if (data && data.length === 0) {
            throw new Error(`Invalid User '${coreUserId}' given`);
        }
        let user = data[0];
        const responseCityUserMapping = await db.get(
            tables.USER_CITYUSER_MAPPING_TABLE,
            null,
            [
              { key: "cityId", value: cityId, sign: "=" },
              { key: "userId", value: coreUserId, sign: "=" },
            ]
        );
        if (
            !responseCityUserMapping.rows ||
            responseCityUserMapping.rows.length === 0
        ) {
            let responseCityUserTable = await db.get(tables.USER_TABLE, cityId, [{key: "username", value: user.username, sign: "="}]);
            if (!responseCityUserTable.rows || responseCityUserTable.rows.length === 0){
                responseCityUserTable = await db.create(tables.USER_TABLE, cityId, user);
                cityUserId = responseCityUserTable.id;
            } else {
              cityUserId = responseCityUserTable.rows[0].id;
            }
            await db.create(tables.USER_CITYUSER_MAPPING_TABLE, null, {
              cityId,
              userId: coreUserId,
              cityUserId,
            });
        } else {
            cityUserId = responseCityUserMapping.rows[0].cityUserId;
        }
        return cityUserId;
    } catch (error) {
        throw new Error(`Error creating cityUserId: ${error}`)
    }
}

function addDefaultImage(categoryId){

    function getRandomNumber(n) {
        return Math.floor(Math.random() * n) + 1;
      }
    const DEFAULTIMAGE = "Defaultimage";
    const categoryName = Object.keys(categories).find(key => categories[key] === +categoryId);
    const moduloValue = getRandomNumber(defaultImageCount[categoryName]);
    const imageName = `admin/${categoryName}/${DEFAULTIMAGE}${moduloValue}.png`;
    return imageName;
}
module.exports = {
    clearSheet,
    fetchData,
    parseGoogleSheetData,
    createNewMediaUser,
    createTemporaryTable,
    getCityUserId
};
