const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');
const { spawnSync } = require('child_process');
const { uploadDataFile } = require('./lib/blob-data');

// Load .env.local for BLOB_READ_WRITE_TOKEN when running locally
const envPath = path.join(__dirname, '.env.local');
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, 'utf8').split('\n').forEach(line => {
    const [key, ...vals] = line.split('=');
    if (key && vals.length) process.env[key.trim()] = vals.join('=').trim();
  });
}

// Data directory for CSV files
const DATA_DIR = path.join(process.cwd(), 'data');
const DAILY_CSV_DIR = 'D:\\daily';
const PROCESSED_DIR = path.join(DATA_DIR, 'processed');
const PROCESSED_TRACKER_FILE = path.join(DATA_DIR, 'processed_files.json');

// Ensure directories exist
function ensureDirectories() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DAILY_CSV_DIR)) {
    fs.mkdirSync(DAILY_CSV_DIR, { recursive: true });
  }
  if (!fs.existsSync(PROCESSED_DIR)) {
    fs.mkdirSync(PROCESSED_DIR, { recursive: true });
  }
}

// Load processed files tracker
function loadProcessedTracker() {
  if (fs.existsSync(PROCESSED_TRACKER_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(PROCESSED_TRACKER_FILE, 'utf8'));
    } catch (error) {
      console.log('Error loading processed tracker, starting fresh');
      return {};
    }
  }
  return {};
}

// Save processed files tracker
function saveProcessedTracker(tracker) {
  fs.writeFileSync(PROCESSED_TRACKER_FILE, JSON.stringify(tracker, null, 2));
}

// Get file hash for tracking changes
function getFileHash(filePath) {
  const stats = fs.statSync(filePath);
  return `${stats.size}_${stats.mtime.getTime()}`;
}

// Check if file needs processing
function needsProcessing(filePath, tracker) {
  const fileName = path.basename(filePath);
  const fileHash = getFileHash(filePath);
  
  if (!tracker[fileName]) {
    return { needsProcessing: true, reason: 'New file' };
  }
  
  if (tracker[fileName].hash !== fileHash) {
    return { needsProcessing: true, reason: 'File modified' };
  }
  
  return { needsProcessing: false, reason: 'Already processed' };
}

// Parse CSV file in chunks to prevent memory issues
function parseDarkPoolTradesChunked(csvFilePath) {
  return new Promise((resolve, reject) => {
    const dateMap = {};
    let rowCount = 0;
    const CHUNK_SIZE = 500; // Smaller chunks for better memory management
    let currentChunk = [];
    
    console.log(`Starting chunked processing: ${path.basename(csvFilePath)}`);
    
    const processChunk = () => {
      // Process current chunk
      currentChunk.forEach(row => {
        // Check if this is a dark pool trade
        if (row.exchange === '4' && row.trf_id && row.trf_id.trim() !== '') {
          // Use prior day as fallback for newly analyzed data
          const priorDay = new Date();
          priorDay.setDate(priorDay.getDate() - 1);
          const tradeDate = new Date(row.timestamp || row.t || priorDay).toISOString().split('T')[0];
          const ticker = (row.ticker || row.symbol || 'UNKNOWN').toUpperCase();
          
          if (!dateMap[tradeDate]) {
            dateMap[tradeDate] = {};
          }
          
          if (!dateMap[tradeDate][ticker]) {
            dateMap[tradeDate][ticker] = {
              ticker: ticker,
              total_volume: 0,
              trade_count: 0,
              avg_price: 0,
              total_value: 0,
              min_price: Infinity,
              max_price: 0
            };
          }
          
          const tickerData = dateMap[tradeDate][ticker];
          const volume = parseInt(row.size || row.volume || 0);
          const price = parseFloat(row.price || row.p || 0);
          
          tickerData.total_volume += volume;
          tickerData.trade_count += 1;
          tickerData.total_value += volume * price;
          tickerData.min_price = Math.min(tickerData.min_price, price);
          tickerData.max_price = Math.max(tickerData.max_price, price);
        }
      });
      
      // Clear chunk to free memory
      currentChunk = [];
    };
    
    fs.createReadStream(csvFilePath)
      .pipe(csv())
      .on('data', (row) => {
        rowCount++;
        currentChunk.push(row);
        
        // Process chunk when it reaches the size limit
        if (currentChunk.length >= CHUNK_SIZE) {
          processChunk();
          
          // Log progress every 5,000 rows
          if (rowCount % 5000 === 0) {
            console.log(`Processed ${rowCount.toLocaleString()} rows from ${path.basename(csvFilePath)}`);
          }
        }
      })
      .on('end', () => {
        // Process remaining rows
        if (currentChunk.length > 0) {
          processChunk();
        }
        
        // Calculate averages and convert to arrays
        Object.keys(dateMap).forEach(date => {
          Object.keys(dateMap[date]).forEach(ticker => {
            const data = dateMap[date][ticker];
            data.avg_price = data.total_value / data.total_volume;
            data.min_price = data.min_price === Infinity ? 0 : data.min_price;
          });
          
          // Convert ticker objects to arrays and sort by volume
          dateMap[date] = Object.values(dateMap[date])
            .sort((a, b) => b.total_volume - a.total_volume);
        });
        
        console.log(`Completed chunked processing ${path.basename(csvFilePath)}: ${rowCount.toLocaleString()} total rows, ${Object.keys(dateMap).length} dates with dark pool trades`);
        resolve(dateMap);
      })
      .on('error', (error) => {
        console.error(`Error processing ${path.basename(csvFilePath)}:`, error);
        reject(error);
      });
  });
}

// Save processed data to JSON files and upload to Vercel Blob
async function saveProcessedData(dateMap, sourceFile) {
  const summary = {
    source_file: path.basename(sourceFile),
    processed_at: new Date().toISOString(),
    total_dates: Object.keys(dateMap).length,
    total_tickers: Object.values(dateMap).reduce((sum, tickers) => sum + tickers.length, 0),
    total_trades: Object.values(dateMap).reduce((sum, tickers) => 
      sum + tickers.reduce((tickerSum, ticker) => tickerSum + ticker.trade_count, 0), 0),
    total_volume: Object.values(dateMap).reduce((sum, tickers) => 
      sum + tickers.reduce((tickerSum, ticker) => tickerSum + ticker.total_volume, 0), 0),
    dates: Object.keys(dateMap).sort()
  };
  
  // Skip summary file creation - only create ticker data files
  // const summaryPath = path.join(PROCESSED_DIR, `${path.basename(sourceFile, '.csv')}_summary.json`);
  // fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2));
  
  // Save detailed data using the original CSV filename
  const processedFileName = path.basename(sourceFile, '.csv') + '.json';
  const datePath = path.join(PROCESSED_DIR, processedFileName);
  
  // Combine all ticker data from all dates into one file
  const allTickers = [];
  Object.keys(dateMap).forEach(d => {
    allTickers.push(...dateMap[d]);
  });
  
  const csvDate = path.basename(sourceFile, '.csv');
  const dateData = {
    // The flat-file name is the Massive session. Signal scoring uses that
    // name, not a timestamp inside the file.
    date: /^\d{4}-\d{2}-\d{2}$/.test(csvDate) ? csvDate : (Object.keys(dateMap)[0] || csvDate),
    csv_date: csvDate,
    source_file: path.basename(sourceFile),
    processed_at: new Date().toISOString(),
    total_tickers: allTickers.length,
    total_trades: allTickers.reduce((sum, ticker) => sum + ticker.trade_count, 0),
    total_volume: allTickers.reduce((sum, ticker) => sum + ticker.total_volume, 0),
    tickers: allTickers
  };
  const jsonString = JSON.stringify(dateData, null, 2);
  fs.writeFileSync(datePath, jsonString);

  if (process.env.BLOB_READ_WRITE_TOKEN) {
    try {
      const blob = await uploadDataFile(processedFileName, jsonString);
      console.log(`☁️  Uploaded ${processedFileName} to Vercel Blob`);
    } catch (err) {
      console.error(`⚠️  Blob upload failed for ${processedFileName}: ${err.message}`);
    }
  }

  return summary;
}

// Rebuild the public track record + homepage scoreboard from the freshly
// processed data and push them to Blob. Incremental + non-fatal — a failure here
// never blocks the dark-pool upload above.
//
// Every flat file this run wrote is scored on that session's own day.
function refreshTrackRecord(ingestedDays) {
  console.log(`\n🔁 Refreshing track record for ${ingestedDays.join(', ')}...`);
  const script = path.join(__dirname, 'scripts', 'refresh-track-record.js');
  const args = [script];
  for (const day of ingestedDays) args.push('--signal-day', day);
  const res = spawnSync(process.execPath, args, { stdio: 'inherit', env: process.env });
  if (res.error) {
    console.error(`⚠️  Track record refresh could not start: ${res.error.message}`);
  } else if (res.status !== 0) {
    console.error('⚠️  Track record refresh exited non-zero (non-fatal).');
  }
}

function publishedSignalDate() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'top-reads.json'), 'utf8')).signal_date || null;
  } catch {
    return null;
  }
}

function describeTick(body) {
  const s = body.signals || {};
  const sys = body.system || {};
  const reasons = Object.entries(s.reasons || {}).map(([k, n]) => `${k} ${n}`).join(', ');
  const parts = [
    `${s.new || 0} new read(s)`,
    `${s.sent || 0} texted`,
    s.deferred ? `${s.deferred} held for quiet hours or market hours` : null,
    s.queued_digest ? `${s.queued_digest} queued for digests` : null,
    s.suppressed ? `${s.suppressed} not sent${reasons ? ` (${reasons})` : ''}` : null,
    s.failed ? `${s.failed} failed` : null,
    body.digests?.sent ? `${body.digests.sent} sent in digests` : null
  ].filter(Boolean);
  console.log(`📲 Kaia saw reads through ${s.latest_date || 'n/a'}: ${parts.join(', ')}.`);
  if (sys.alerts_enabled === false) console.log('⚠️  Alerts are OFF (KIMI_ALERTS_ENABLED on Vercel or the admin switch). Nothing was texted.');
  if (sys.dry_run === true) console.log('⚠️  Dry run is ON (KIMI_DRY_RUN on Vercel). Texts were logged, not sent.');
}

// Ask the live site to text the reads refresh-track-record just published.
// The tick is idempotent, so retrying never texts a read twice.
async function triggerKaiaAlerts() {
  if (args.includes('--no-alerts') || process.env.KAIA_TRIGGER_ALERTS === 'false') {
    console.log('\n📵 Skipping the Kaia alert trigger (--no-alerts).');
    return;
  }
  const secret = process.env.CRON_SECRET || process.env.KIMI_CRON_SECRET || process.env.ADMIN_SECRET;
  if (!secret) {
    console.error('\n⚠️  Kaia alerts not triggered: set CRON_SECRET or KIMI_CRON_SECRET in .env.local.');
    return;
  }
  const base = (process.env.KIMI_PUBLIC_BASE_URL || process.env.NEXT_PUBLIC_BASE_URL || 'https://www.kahfcapital.com').replace(/\/+$/, '');
  const expected = publishedSignalDate();
  const waits = [0, 45000, 120000];
  console.log(`\n📲 Asking ${base} to text the ${expected || 'latest'} reads...`);
  for (let attempt = 0; attempt < waits.length; attempt += 1) {
    if (waits[attempt]) await new Promise((resolve) => setTimeout(resolve, waits[attempt]));
    try {
      const res = await fetch(`${base}/api/kaia/jobs/tick?source=publisher`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${secret}` }
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        console.error(`⚠️  Kaia tick returned HTTP ${res.status}${body.error ? `: ${body.error}` : ''}`);
        continue;
      }
      if (body.signals?.ok === false) {
        console.error(`⚠️  Kaia could not read the signal feed (${body.signals.reason || body.signals.error || 'unknown'}).`);
        continue;
      }
      // Blob can serve the previous copy for a moment after an overwrite.
      const behind = expected && body.signals?.latest_date && body.signals.latest_date < expected;
      if (behind && attempt < waits.length - 1) {
        console.log(`   The site still shows reads through ${body.signals.latest_date}; asking again shortly.`);
        continue;
      }
      describeTick(body);
      return;
    } catch (err) {
      console.error(`⚠️  Kaia tick failed: ${err.message}`);
    }
  }
  console.error('⚠️  Kaia did not confirm the new reads. The scheduled tick will pick them up.');
}

// Keep Kaia's full-history index on the same days the scanner just ingested.
// Non-fatal: the latest scanner day still comes from the daily blob files.
function refreshHistoryIndex(days) {
  const indexScript = path.join(__dirname, 'scripts', 'build-scanner-history-index.js');
  const manifest = path.join(__dirname, 'data', 'history-index', 'manifest.json');
  if (!fs.existsSync(manifest)) {
    console.log('\n📚 History index is not built yet. Run: npm run build-history-index');
    return;
  }
  for (const day of days) {
    const filePath = path.join(PROCESSED_DIR, `${day}.json`);
    if (!fs.existsSync(filePath)) continue;
    console.log(`\n📚 Updating dark-pool history index for ${day}...`);
    const args = [indexScript, '--append', filePath];
    if (process.env.BLOB_READ_WRITE_TOKEN) args.push('--upload');
    const res = spawnSync(process.execPath, args, { stdio: 'inherit', env: process.env });
    if (res.error) {
      console.error(`⚠️  History index update could not start: ${res.error.message}`);
    } else if (res.status !== 0) {
      console.error('⚠️  History index update exited non-zero (non-fatal).');
    }
  }
}

// Get all CSV files in the daily directory
function getAllCSVFiles() {
  const files = fs.readdirSync(DAILY_CSV_DIR)
    .filter(file => file.endsWith('.csv'))
    .map(file => ({
      name: file,
      path: path.join(DAILY_CSV_DIR, file),
      size: fs.statSync(path.join(DAILY_CSV_DIR, file)).size
    }))
    .sort((a, b) => a.size - b.size); // Process smaller files first
  
  return files;
}

// Main processing function
async function processAllCSV(forceReprocess = false) {
  try {
    ensureDirectories();
    
    const csvFiles = getAllCSVFiles();
    const tracker = loadProcessedTracker();
    
    if (csvFiles.length === 0) {
      console.log('No CSV files found in D:\\daily directory');
      return;
    }
    
    console.log(`Found ${csvFiles.length} CSV files to check`);
    
    const results = [];
    let filesToProcess = [];
    
    // Check which files need processing
    csvFiles.forEach(csvFile => {
      const check = needsProcessing(csvFile.path, tracker);
      
      if (forceReprocess || check.needsProcessing) {
        filesToProcess.push({ ...csvFile, reason: check.reason });
        console.log(`📋 ${csvFile.name}: ${check.reason}`);
      } else {
        console.log(`✅ ${csvFile.name}: Already processed (skipping)`);
      }
    });
    
    if (filesToProcess.length === 0) {
      console.log('\n🎉 All files are already processed! Use --force to reprocess.');
      // The CSVs did not change, but a read from the last run can still be
      // inside the 72-hour texting window. The tick sends each read once.
      await triggerKaiaAlerts();
      return;
    }
    
    console.log(`\n🔄 Processing ${filesToProcess.length} files...`);
    
    // Process files
    for (const csvFile of filesToProcess) {
      console.log(`\nProcessing file: ${csvFile.name} (${(csvFile.size / 1024 / 1024).toFixed(2)} MB) - ${csvFile.reason}`);
      
      try {
        // Parse dark pool trades with chunked processing
        const dateMap = await parseDarkPoolTradesChunked(csvFile.path);
        
        if (Object.keys(dateMap).length === 0) {
          console.log(`No dark pool trades found in ${csvFile.name}`);
          results.push({
            file: csvFile.name,
            status: 'completed',
            message: 'No dark pool trades found',
            trades_found: 0
          });
          
          // Update tracker even for files with no dark pool trades
          tracker[csvFile.name] = {
            hash: getFileHash(csvFile.path),
            processed_at: new Date().toISOString(),
            status: 'no_dark_pool_trades'
          };
          continue;
        }
        
        const summary = await saveProcessedData(dateMap, csvFile.name);
        
        const totalTrades = Object.values(dateMap).reduce((sum, tickers) => 
          sum + tickers.reduce((tickerSum, ticker) => tickerSum + ticker.trade_count, 0), 0);
        
        results.push({
          file: csvFile.name,
          status: 'completed',
          trades_found: totalTrades,
          dates_processed: Object.keys(dateMap).length,
          total_tickers: summary.total_tickers,
          total_volume: summary.total_volume
        });
        
        // Update tracker
        tracker[csvFile.name] = {
          hash: getFileHash(csvFile.path),
          processed_at: new Date().toISOString(),
          status: 'completed',
          trades_found: totalTrades,
          dates_processed: Object.keys(dateMap).length
        };
        
        console.log(`✅ Successfully processed ${csvFile.name}: ${totalTrades} dark pool trades across ${Object.keys(dateMap).length} dates`);
        
      } catch (error) {
        console.error(`❌ Error processing ${csvFile.name}:`, error.message);
        results.push({
          file: csvFile.name,
          status: 'error',
          error: error.message
        });
        
        // Update tracker with error status
        tracker[csvFile.name] = {
          hash: getFileHash(csvFile.path),
          processed_at: new Date().toISOString(),
          status: 'error',
          error: error.message
        };
      }
    }
    
    // Save updated tracker
    saveProcessedTracker(tracker);
    
    console.log('\n=== PROCESSING SUMMARY ===');
    console.log(`Files processed: ${results.length}`);
    console.log(`Results saved to: ${PROCESSED_DIR}`);
    console.log(`Tracker saved to: ${PROCESSED_TRACKER_FILE}`);
    
    results.forEach(result => {
      if (result.status === 'completed') {
        console.log(`✅ ${result.file}: ${result.trades_found} trades, ${result.dates_processed} dates`);
      } else {
        console.log(`❌ ${result.file}: ${result.error}`);
      }
    });

    // New dark-pool data landed — refresh the track record so the site stays current.
    const ingestedDays = results
      .filter(r => r.status === 'completed' && r.trades_found > 0)
      .map(r => path.basename(r.file, '.csv'))
      .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    if (ingestedDays.length > 0) {
      refreshTrackRecord(ingestedDays);
      await triggerKaiaAlerts();
      refreshHistoryIndex(ingestedDays);
    }

  } catch (error) {
    console.error('Error in CSV processing:', error);
  }
}

// Check command line arguments
const args = process.argv.slice(2);
const forceReprocess = args.includes('--force') || args.includes('-f');

// Run the processor if this script is executed directly
if (require.main === module) {
  console.log('🚀 Dark Pool CSV Processor');
  console.log('========================');
  
  if (forceReprocess) {
    console.log('⚠️  Force reprocess mode: Will reprocess all files');
  } else {
    console.log('📋 Smart mode: Will only process new or modified files');
  }
  
  console.log('');
  processAllCSV(forceReprocess);
}

module.exports = { processAllCSV };