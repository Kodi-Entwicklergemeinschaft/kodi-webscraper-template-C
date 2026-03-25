const tables = require("./constants/tableNames");
const { Database } = require("utils-heidi");
require("dotenv").config();
const { fetchData, parseGoogleSheetData, createNewMediaUser, createTemporaryTable, clearSheet, getCityUserId } = require("./utils");

async function processInput(input, service) {
    let log = await service.startProcess(input.id);
    if (log) {
      try {
        const parsedInput = JSON.parse(input.input);
        const output = await uploadListings(parsedInput);
        await service.endProcess(log.logId, null, JSON.stringify(output));
      } catch (err) {
        await service.endProcess(log.logId, err.stack, null, true);
      } finally {
        return true;
      }
    } else {
      return false;
    }
}

async function uploadListings(input){
  if (!input.mediaaccount) {
    throw new Error(`Invalid input: The params mediaaccount is not present`);
  }
  try {
    const db = new Database(
        process.env.DATABASE_HOST,
        process.env.DATABASE_USER,
        process.env.DATABASE_PASSWORD,
        process.env.DATABASE_NAME,
        process.env.DATABASE_PORT
    );
      
    const responseMediaAccount = await db.get(tables.MEDIA_ACCOUNT, null, [
      { key: "id", value: input.mediaaccount, sign: "=" },
    ]);

    if (
      responseMediaAccount &&
      responseMediaAccount.rows &&
      responseMediaAccount.rows.length == 0
    ) {
      throw new Error(`Invalid media account id: The account id is not present`);
    }

    let sheetId;
    if(!responseMediaAccount.rows[0].accountid){
      throw new Error(`Invalid media account id: The sheet id is not present`);
    } else {
      sheetId = responseMediaAccount.rows[0].accountid
    }

    const username = responseMediaAccount.rows[0].username;
    const cityId = responseMediaAccount.rows[0].cityid;
    const metadata = responseMediaAccount.rows[0].metadata? JSON.parse(responseMediaAccount.rows[0].metadata): false;
    let pageName;
    const accountWebsite = metadata.accountWebsite;
    const showExternal = metadata.showExternal;
    const doNotClearSheet = metadata.doNotClearSheet;
    if(!metadata.pageName){
      throw new Error(`The pageName is not present in the metadata`);
    } else {
      pageName = metadata.pageName;
    }
    if(!metadata.categoryId){
      throw new Error(`The categoryId is not present in the metadata`);
    }
    const categoryId = metadata.categoryId;
    if(metadata.categoryId == 1 && !metadata.subcategoryId){ //check if news category has a subcategory
      throw new Error(`The subcategoryId is not present in the metadata`);
    } 
    const sheetData = await fetchData({sheetId, pageName});
    if(!metadata.userId){
      userId = await createNewMediaUser(username, accountWebsite, metadata);
    } else {
      userId = metadata.userId
    }
    //const cityUserId = await getCityUserId(userId, cityId);
    let updatedListings = [];
    for (let i = 0; i < sheetData.length; i++) {
        const response = await parseGoogleSheetData(sheetData[i], userId, showExternal, metadata, categoryId)
        if (response) {
          updatedListings.push(response);
        }
    }
      
    if(updatedListings && updatedListings.length > 0) {

      const tableName = await createTemporaryTable(updatedListings);
      const mergeQuery = `insert into listings (userId, title, description, website, createdAt, startDate, expiryDate, endDate, categoryId, subcategoryId, statusId, sourceId, externalId, showExternal, place, address)
      select t2.userId, t2.title, t2.description, t2.website, t2.createdAt, t2.startDate, t2.expiryDate, t2.endDate, t2.categoryId, t2.subcategoryId, t2.statusId, t2.sourceId, t2.externalId, t2.showExternal, t2.place, t2.address
      from ${tableName} t2 left join listings t1
      on t2.externalId = t1.externalId
      where t1.externalId is null;`;

      const joinIdquery = `UPDATE ${tableName} temp
      INNER JOIN listings main ON temp.externalId = main.externalId
      SET temp.id = main.id where temp.externalId is not null;`;

      const insertMappingQuery = `INSERT INTO city_listing_mappings (cityId, listingId, statusId)
          SELECT ${cityId}, temp.id, temp.statusId
          FROM ${tableName} temp
          WHERE temp.id IS NOT NULL
          AND NOT EXISTS (
              SELECT 1 
              FROM city_listing_mappings clm
              WHERE clm.listingId = temp.id
              AND clm.cityId = ${cityId}
      );`;

      const updateMappingStatusQuery = `UPDATE city_listing_mappings clm
          INNER JOIN ${tableName} temp ON clm.listingId = temp.id AND clm.cityId = ${cityId}
          SET clm.statusId = temp.statusId;`;

      const deleteQuery = `DELETE FROM listing_images WHERE listingId in (Select id FROM ${tableName});`;

      const addImageQuery = `INSERT INTO listing_images (imageOrder, logo, listingId)
      SELECT 1 as imageOrder, t.logo, t.id as listingId
      FROM ${tableName} t`;

      const dropTempTableQuery = `DROP TABLE IF EXISTS ${tableName};`;

      try {
        await db.callQuery(mergeQuery);
        await db.callQuery(joinIdquery);
        await db.callQuery(insertMappingQuery);
        await db.callQuery(updateMappingStatusQuery);
        await db.callQuery(deleteQuery);
        await db.callQuery(addImageQuery);
        await db.callQuery(dropTempTableQuery);
      } catch (error) {
        throw new Error(`${error}`);
      }
      console.log('Listings added to the database: ' + username );
      if (!doNotClearSheet) {
        await clearSheet({sheetId, pageName});
      }
      return { message: 'Merged Listings:' + username};
    } else if (updatedListings && updatedListings.length === 0) {
      if (!doNotClearSheet) {
        await clearSheet({sheetId, pageName}); // if the sheet contains data, but are irrelevent to add to database.  eg: old news
      }
      return { message: 'No listings to add: ' + username};
    }
  } catch (error) {
    if (error.name === 'AxiosError') {
      let err = JSON.stringify(error.response.data)
      throw new Error(`Error fetching google sheets: ${err}`); 
    }
    throw new Error(`Error: ${error.message}`);
  }
}

module.exports = {
    uploadListings,
    processInput
  };
