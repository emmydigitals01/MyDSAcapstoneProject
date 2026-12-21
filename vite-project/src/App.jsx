import { AppBar, Container, Toolbar, Typography } from '@mui/material'
import { Route, Routes, Link as RouterLink } from 'react-router-dom'
import Home from './Home.jsx'
import EventsPage from './EventsPage.jsx'

function App() {
  return (
    <>
      <AppBar position="static">
        <Toolbar>
          <Typography variant="h6" component={RouterLink} to="/" color="inherit" sx={{ textDecoration: 'none' }}  >
           Event
          </Typography>
        </Toolbar>
      </AppBar>
      <Container>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/events/:id" element={<EventsPage />} />
          <Route path="*" element={<Typography variant="h6">Page not found</Typography>} />
        </Routes>
      </Container>
    </>
    
  )
}

export default App
 