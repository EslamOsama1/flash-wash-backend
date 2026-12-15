const express = require('express')
const cors = require('cors');
const app = express()
const appError = require('./utils/appError')


const washOrderRouter = require('./routes/washOrderRoutes')
const globalErrorHandler = require('./controllers/errorController')
const packageRouter = require('./routes/packageRoutes');
const operationalManagerRouter = require('./routes/operationalManagerRoutes');
const paymentSettingRouter = require('./routes/paymentSettingRoutes');
const workerRouter = require('./routes/workerRoutes');
const adminRouter = require('./routes/adminRoutes');
const financialRouter = require('./routes/financialRoutes');
const attendanceRouter = require('./routes/attendanceRoutes');
const expenseRouter = require('./routes/expenseRoutes');
const qualityRouter = require('./routes/qualityRoutes');
const businessSettingRouter = require('./routes/businessSettingRoutes');
const helperRouter = require('./routes/helperRoutes');

app.use(cors());
app.use('/api/v1/whatsapp', require('./routes/whatsappRoutes'));
app.use(express.json());


app.use('/api/v1/Orders', washOrderRouter)
app.use('/api/v1/packages', packageRouter);
app.use('/api/v1/operations', operationalManagerRouter);
app.use('/api/v1/payment-settings', paymentSettingRouter);
app.use('/api/v1/workers', workerRouter);
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1/financial', financialRouter);
app.use('/api/v1/attendance', attendanceRouter);
app.use('/api/v1/expenses', expenseRouter);
app.use('/api/v1/quality', qualityRouter);
app.use('/api/v1/business-settings', businessSettingRouter);
app.use('/api/v1/helpers', helperRouter);

app.use(globalErrorHandler)
module.exports = app
