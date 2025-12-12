/* eslint-disable react/prop-types */
import { NavLink, useNavigate, useLocation } from 'react-router-dom'
import {
  Box,
  VStack,
  Flex,
  Text,
  Icon,
  Image,
  Divider,
  useColorModeValue,
  Drawer,
  DrawerContent,
  DrawerOverlay,
  DrawerCloseButton,
  IconButton,
  useDisclosure,
  Tooltip,
  useBreakpointValue,
  Portal,
} from '@chakra-ui/react'
import {
  HomeIcon,
  UserGroupIcon,
  ChartBarIcon,
  Cog6ToothIcon,
  ArrowLeftOnRectangleIcon,
  Bars3Icon,
  BuildingOfficeIcon,
  AcademicCapIcon,
  MapPinIcon,
  UsersIcon,
  IdentificationIcon,
  QueueListIcon,
  ClipboardDocumentIcon,
  MoonIcon,
  DocumentCheckIcon,
  PencilSquareIcon,
  DocumentTextIcon,
} from '@heroicons/react/24/outline'
import { authService } from '../../services/authService'
import { useState, useRef } from 'react'
import Logo from '../../assets/img/FLAME.png'

// ---------- ActiveSelector (handles both expanded & collapsed states) ----------
const ActiveSelector = ({ isActive, isCollapsed }) => {
  const innerStroke = useColorModeValue('rgba(59,130,246,0.18)', 'rgba(236,72,153,0.16)')
  if (!isActive) return null

  // Collapsed: circular halo behind icon
  if (isCollapsed) {
    return (
      <Box
        position="absolute"
        inset="0"
        display="flex"
        alignItems="center"
        justifyContent="center"
        zIndex={0}
        pointerEvents="none"
      >
        <Box
          boxSize="44px"
          borderRadius="full"
          bg="white"
          opacity={0.95}
          transform="translateX(2px)"
          boxShadow={`0 6px 18px rgba(0,0,0,0.10), inset 0 0 0 1.2px ${innerStroke}`}
        />
      </Box>
    )
  }

  // Expanded: pill that protrudes with rounded right bulge (organic)
  return (
    <Box
      position="absolute"
      top="6px"
      left="6px"
      right="-56px"           // strong protrusion to the right
      height="44px"          // match row height for pill look
      zIndex={0}
      borderRadius="28px 999px 999px 28px"
      bg="white"
      boxShadow={`0px 10px 30px rgba(0,0,0,0.08), inset 0 0 0 1.2px ${innerStroke}`}
      backdropFilter="blur(12px)"
      transition="all 240ms cubic-bezier(.19,1,.22,1)"
      css={{
        // organic outer bubble (smooth, not square)
        '&::after': {
          content: '""',
          position: 'absolute',
          top: '50%',
          right: '-10px',
          transform: 'translateY(-50%)',
          width: '56px',
          height: '56px',
          borderRadius: '50%',
          background: 'white',
          boxShadow: `0 8px 30px rgba(0,0,0,0.08), inset 0 0 0 1.2px ${innerStroke}`,
        },
        // subtle inner gloss on joint
        '&::before': {
          content: '""',
          position: 'absolute',
          top: '50%',
          right: '-6px',
          transform: 'translateY(-50%)',
          width: '36px',
          height: '36px',
          borderRadius: '50%',
          background: 'rgba(255,255,255,0.85)',
          opacity: 0.08,
        }
      }}
    />
  )
}

// ---------- NavItemContent (compact, professional spacing) ----------
const NavItemContent = ({ item, isActive, isCollapsed, iconSize, fontSize, isSecondary }) => {
  const textColor = useColorModeValue('whiteAlpha.900', 'whiteAlpha.900')
  const iconColor = useColorModeValue('whiteAlpha.900', 'whiteAlpha.900')
  const activeTextColor = useColorModeValue('blue.700', 'purple.700')
  const activeIconColor = useColorModeValue('blue.700', 'purple.700')

  return (
    <Flex
      align="center"
      justify={isCollapsed ? 'center' : 'flex-start'}
      px={isCollapsed ? 2 : 3}
      py={2}                        // reduced vertical padding for compactness
      rounded="md"
      transition="all 0.22s ease-out"
      transform={isActive ? 'scale(1.02)' : 'scale(1)'}
      _hover={{
        transform: isCollapsed ? 'scale(1.04)' : 'translateX(6px)',
        bg: isActive ? 'transparent' : 'whiteAlpha.080',
      }}
      gap={3}
      opacity={isSecondary ? 0.92 : 1}
      whiteSpace="nowrap"
      overflow="hidden"
      position="relative"
      zIndex="1"
      cursor="pointer"
      alignItems="center"
      minH="44px"                   // consistent row height
    >
      <Icon
        as={item.icon}
        boxSize={iconSize}
        color={isActive ? activeIconColor : iconColor}
        transition="all 0.22s ease-out"
        style={{ flex: '0 0 auto' }}
      />
      {!isCollapsed && (
        <Text
          ml={0}
          fontSize={fontSize}
          fontWeight={isActive ? 'semibold' : 'medium'}
          color={isActive ? activeTextColor : textColor}
          transition="all 0.22s ease-out"
          textOverflow="ellipsis"
          overflow="hidden"
          letterSpacing={isActive ? '0.02em' : 'normal'}
        >
          {item.name}
        </Text>
      )}
    </Flex>
  )
}

// ---------- Main Sidebar component ----------
function Sidebar() {
  const navigate = useNavigate()
  const location = useLocation()
  const user = authService.getCurrentUser()
  const { isOpen, onOpen, onClose } = useDisclosure()
  const isDesktop = useBreakpointValue({ base: false, md: true })
  const [isCollapsed, setIsCollapsed] = useState(isDesktop)
  const timeoutRef = useRef(null)
  const containerRef = useRef(null)

  // Responsive values
  const sidebarWidth = useBreakpointValue({ base: '64px', md: '220px', lg: '240px' })
  const collapsedWidth = useBreakpointValue({ base: '64px', md: '64px', lg: '72px' })
  const iconSize = useBreakpointValue({ base: '18px', md: '20px', lg: '22px' })
  const fontSize = useBreakpointValue({ base: '12px', md: '13px' })
  const spacing = useBreakpointValue({ base: 1, md: 1, lg: 1 }) // compact spacing
  const logoSize = useBreakpointValue({ base: '32px', md: '64px', lg: '72px' })
  const paddingX = useBreakpointValue({ base: 2, md: 3, lg: 4 })
  const margin = useBreakpointValue({ base: 3, md: 4, lg: 6 })

  // Glassmorphism background
  const sidebarBg = useColorModeValue(
    'linear-gradient(135deg, rgba(30,58,138,0.98) 0%, rgba(59,130,246,0.98) 100%)',
    'linear-gradient(135deg, rgba(88,28,135,0.98) 0%, rgba(236,72,153,0.98) 100%)'
  )
  const borderColor = useColorModeValue('rgba(3,105,161,0.12)', 'rgba(200,100,150,0.08)')

  const allNavigation = [
    { name: 'Dashboard', href: '/', icon: HomeIcon, roles: ['admin', 'RC', 'user', 'Council', 'AdminLite'] },
    { name: 'StudentInfo', href: '/roles', icon: AcademicCapIcon, roles: ['admin', 'RC', 'Council', 'user', 'AdminLite'] },
    { name: 'Student Housing', href: '/departments', icon: BuildingOfficeIcon, roles: ['admin', 'RC', 'user', 'Council', 'AdminLite'] },
    { name: 'Parent Info', href: '/parentsinfo', icon: UsersIcon, roles: ['admin', 'RC', 'user', 'Council', 'AdminLite'] },
    { name: 'Tracking Info', href: '/trackinginfo', icon: MapPinIcon, roles: ['admin', 'RC', 'user', 'Council', 'AdminLite'] },
    { name: 'StudentStatus', href: '/studentStatus', icon: BuildingOfficeIcon, roles: ['admin', 'RC', 'user', 'AdminLite'] },
    { name: 'NightOut Status', href: '/nightout', icon: MoonIcon, roles: ['admin', 'RC', 'user', 'AdminLite'] },
    { name: 'Declaration Form', href: '/declaration-form', icon: PencilSquareIcon, roles: ['admin', 'Council'] },
    { name: 'IDcard generation', href: '/analytics', icon: IdentificationIcon, roles: ['admin', 'AdminLite'] },
    { name: 'Dean Certificates', href: '/certificates', icon: DocumentCheckIcon, roles: ['admin', 'AdminLite'] },
    { name: 'Queue Management', href: '/calendar', icon: QueueListIcon, roles: ['admin', 'AdminLite'] },
    { name: 'Users', href: '/users', icon: UserGroupIcon, roles: ['admin'] },
    { name: 'Queue Dashboard', href: '/queue-dashboard', icon: ChartBarIcon, roles: ['AdminLite'] },
    { name: 'Queue Grabber', href: '/queue-grabber', icon: QueueListIcon, roles: ['AdminLite'] },
    { name: 'Report Day', href: '/report-day', icon: ClipboardDocumentIcon, roles: ['admin', 'AdminLite'] },
    { name: 'Report Day Dashboard', href: '/report-day-dashboard', icon: ChartBarIcon, roles: ['admin', 'AdminLite'] },
    { name: 'Documentation & License', href: '/profile', icon: DocumentTextIcon, roles: ['admin', 'RC', 'user', 'AdminLite', 'Council'] },
  ]

  const mainNavigation = allNavigation.filter(item => item.roles.includes(user?.role))
  const secondaryNavigation = [
    { name: 'Settings', href: '/settings', icon: Cog6ToothIcon, roles: ['admin'] },
    { name: 'Logout', href: '#', icon: ArrowLeftOnRectangleIcon, onClick: () => { authService.logout(); navigate('/login') }, roles: ['admin', 'RC', 'user'] },
  ].filter(item => item.roles.includes(user?.role))

  // ---------- NavItem ----------
  const NavItem = ({ item, isSecondary = false, onClose, isCollapsed, iconSize, fontSize }) => {
    const location = useLocation()
    const isActive = location.pathname === item.href

    if (item.onClick) {
      return (
        <Box
          as="button"
          w="full"
          onClick={() => { item.onClick(); onClose?.(); }}
          position="relative"
          my={1}
        >
          <NavItemContent
            item={item}
            isActive={false}
            isCollapsed={isCollapsed}
            iconSize={iconSize}
            fontSize={fontSize}
            isSecondary={isSecondary}
          />
        </Box>
      )
    }

    return (
      <NavLink to={item.href} className="w-full" onClick={() => onClose?.()}>
        <Box
          position="relative"
          my={1}
          overflow="visible"
        >
          {/* ActiveSelector placed behind the content */}
          <ActiveSelector isActive={isActive} isCollapsed={isCollapsed} />
          <NavItemContent
            item={item}
            isActive={isActive}
            isCollapsed={isCollapsed}
            iconSize={iconSize}
            fontSize={fontSize}
            isSecondary={isSecondary}
          />
        </Box>
      </NavLink>
    )
  }

  // ---------- SidebarContent ----------
  const SidebarContent = ({ onClose: onDrawerClose = () => {}, isMobile = false }) => (
    <Box
      ref={containerRef}
      bg={sidebarBg}
      backdropFilter="blur(10px)"
      color="white"
      py={spacing}
      px={isCollapsed && !isMobile ? 2 : paddingX}
      position="relative"
      transition="all 0.28s ease-in-out"
      w={isCollapsed && !isMobile ? collapsedWidth : sidebarWidth}
      borderRadius="28px"
      boxShadow="xl"
      border="1px solid"
      borderColor={borderColor}
      onMouseEnter={!isMobile ? () => {
        if (timeoutRef.current) clearTimeout(timeoutRef.current)
        setIsCollapsed(false)
      } : undefined}
      onMouseLeave={!isMobile ? () => {
        timeoutRef.current = setTimeout(() => {
          setIsCollapsed(true)
        }, 900)
      } : undefined}
      h="100%"
      // allow selector to protrude
      overflowX="visible"
    >
      <Flex direction="column" minH="full">
        {/* Logo / header — sticky so it doesn't scroll with the menu */}
        <Flex
          direction="column"
          align="center"
          pos="sticky"
          top="12px"
          zIndex={3}
          py={2}
          px={2}
          bg="transparent"
        >
          <Image
            boxSize={isCollapsed && !isMobile ? '32px' : logoSize}
            src={Logo}
            alt="FLAME Logo"
            fallbackSrc="https://via.placeholder.com/80"
            bg="white"
            borderRadius="md"
            objectFit="contain"
            transition="transform 0.18s ease-in-out"
            _hover={{ transform: "scale(1.03)" }}
          />

          {/* small title or system label (keeps sticky) */}
          {!isCollapsed && (
            <Text mt={2} fontSize="xs" color="whiteAlpha.800" textTransform="uppercase" letterSpacing="widest">
              Main Menu
            </Text>
          )}
        </Flex>

        {/* Navigation wrapper — make this scrollable only */}
        <Box
          mt={3}
          mb={3}
          px={isCollapsed ? 1 : 0}
          // critical: this area should scroll while header stays fixed
          flex="1 1 auto"
          overflowY="auto"
          overflowX="visible"
          css={{
            // preserve smooth scrolling and hide scrollbar visual
            scrollbarWidth: 'none',
            msOverflowStyle: 'none',
          }}
          // allow webkit scrollbar hide
          sx={{ '&::-webkit-scrollbar': { display: 'none' } }}
        >
          <VStack spacing={0} align="stretch" minH={0}>
            {mainNavigation.map(item => (
              <NavItem
                key={item.name}
                item={item}
                onClose={onDrawerClose}
                isCollapsed={isCollapsed && !isMobile}
                iconSize={iconSize}
                fontSize={fontSize}
              />
            ))}
          </VStack>

          {/* System section pinned to bottom of scroll area */}
          <Box mt={6} pb={4}>
            <Divider borderColor="whiteAlpha.300" opacity={0.5} />
            <VStack spacing={0.5} align="stretch" mt={3}>
              {secondaryNavigation.map(item => (
                <NavItem
                  key={item.name}
                  item={item}
                  isSecondary
                  onClose={onDrawerClose}
                  isCollapsed={isCollapsed && !isMobile}
                  iconSize={iconSize}
                  fontSize={fontSize}
                />
              ))}
            </VStack>
          </Box>
        </Box>
      </Flex>
    </Box>
  )

  // ---------- Mobile menu button ----------
  const MobileMenuButton = () => (
    <Portal>
      <IconButton
        display={{ base: 'flex', md: 'none' }}
        onClick={onOpen}
        variant="ghost"
        position="fixed"
        top="50px"
        left="16px"
        zIndex="20"
        icon={<Bars3Icon className="h-6 w-6" color={useColorModeValue('black', 'white')} />}
        aria-label="Open menu"
        color="black"
        _hover={{
          bg: useColorModeValue('whiteAlpha.200', 'whiteAlpha.200'),
          transform: 'scale(1.05)'
        }}
        transition="all 0.18s ease-out"
      />
    </Portal>
  )

  return (
    <>
      <MobileMenuButton />
      <Box
        as="aside"
        transition="all 0.2s"
        w={isCollapsed ? collapsedWidth : sidebarWidth}
        display={{ base: 'none', md: 'block' }}
        m={margin}
        h="calc(100vh - 2 * var(--chakra-space-4))"
        // allow protrusion out of the aside boundary
        overflow="visible"
      >
        <SidebarContent />
      </Box>

      {/* Mobile Drawer */}
      <Box display={{ base: 'block', md: 'none' }}>
        <Drawer isOpen={isOpen} placement="left" onClose={onClose} size="md">
          <DrawerOverlay />
          <DrawerContent bg="transparent" pt={margin} pb={margin} pl={margin}>
            <DrawerCloseButton color="white" />
            <SidebarContent onClose={onClose} isMobile={true} />
          </DrawerContent>
        </Drawer>
      </Box>
    </>
  )
}

export default Sidebar
